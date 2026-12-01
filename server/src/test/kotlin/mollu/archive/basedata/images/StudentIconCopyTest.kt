package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.TestWebp
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.jooq.tables.references.STUDENTS
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.util.unit.DataSize
import java.nio.file.Path
import kotlin.io.path.createDirectories
import kotlin.io.path.createFile
import kotlin.io.path.deleteExisting
import kotlin.io.path.writeBytes
import kotlin.io.path.writeText
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The student icon copy against the test database, a local folder store and a stand-in for
 * SchaleDB on 127.0.0.1 (plan step 4, section 14, test 5). The import runs first with the base URL
 * set to the stand-in, so that the 20 fixture students' source addresses point at it. No internet,
 * no game image. The copier only sees an [AssetStore]; the S3 side is the contract test's.
 */
class StudentIconCopyTest : BaseDataDbTest() {
    @Autowired
    lateinit var copier: StudentArtCopier

    @Autowired
    lateinit var assetsProperties: AssetsProperties

    @Autowired
    lateinit var iconProperties: StudentIconsProperties

    @TempDir
    lateinit var root: Path

    lateinit var store: LocalFolderAssetStore

    @BeforeEach
    fun importStudents() {
        server.reset()
        store = LocalFolderAssetStore(root)
        runImport()
        assertEquals(
            STUDENT_IDS.map { server.iconUrl(it) },
            dsl
                .select(STUDENTS.IMAGE_SOURCE_URL)
                .from(STUDENTS)
                .orderBy(STUDENTS.ID)
                .fetch(STUDENTS.IMAGE_SOURCE_URL),
        )
    }

    private fun copy(
        all: Boolean = false,
        store: AssetStore = this.store,
        source: StudentIconSource? = null,
    ): StudentIconCopyResult = copier.run(all = all, store = store, source = source)

    /** Every student's `image_key`, by ID. */
    private fun keys(): Map<Int, String?> =
        dsl
            .select(STUDENTS.ID, STUDENTS.IMAGE_KEY)
            .from(STUDENTS)
            .orderBy(STUDENTS.ID)
            .fetch()
            .associate { it.value1()!! to it.value2() }

    private fun row(id: Int) = dsl.selectFrom(STUDENTS).where(STUDENTS.ID.eq(id)).fetchSingle()

    private fun listed(store: AssetStore = this.store) = store.list(AssetPrefixes.STUDENT_ICON)

    private fun expectedKey(id: Int) = AssetKeys.studentIcon(id, server.iconBytes(id))

    private fun flag(scope: String) {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', ?, 'test', now())",
            scope,
        )
    }

    private fun correctSource(
        id: Int,
        url: String,
    ) {
        dsl.execute(
            "insert into base_data_corrections " +
                "(entity, entity_key, field, corrected_value, origin, note, updated_at) " +
                "values ('student', ?, 'imageSourceUrl', cast(? as jsonb), 'admin', 'test', now())",
            id.toString(),
            "\"$url\"",
        )
        runImport()
        assertEquals(url, row(id).imageSourceUrl)
    }

    private fun StudentIconCopyResult.failures(reason: StudentIconFailureReason): List<Int> =
        failures.filter { it.reason == reason }.map { it.studentId }

    // -----------------------------------------------------------------------------------------
    // I1: the same input twice
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a second run copies nothing and sends no request, and the all mode only asks`() {
        val updatedAt =
            dsl
                .select(
                    STUDENTS.ID,
                    STUDENTS.UPDATED_AT,
                ).from(STUDENTS)
                .fetchMap(STUDENTS.ID, STUDENTS.UPDATED_AT)

        val first = copy()

        assertEquals(0, first.exitCode, first.toString())
        assertEquals(listOf(20, 0, 0, 20), listOf(first.copied, first.unchanged, first.failed, first.requests))
        val keys = keys()
        assertEquals(STUDENT_IDS.associateWith { expectedKey(it) }, keys)
        assertEquals(keys.values.map { it!! }.sorted(), listed())
        for (id in STUDENT_IDS) {
            assertContentEquals(server.iconBytes(id), store.read(keys.getValue(id)!!))
            assertEquals(server.iconUrl(id), row(id).imageCopiedFrom)
        }
        // The copy is not a change of the base data.
        assertEquals(
            updatedAt,
            dsl.select(STUDENTS.ID, STUDENTS.UPDATED_AT).from(STUDENTS).fetchMap(STUDENTS.ID, STUDENTS.UPDATED_AT),
        )

        server.requests.clear()
        val second = copy()

        assertEquals(0, second.exitCode)
        assertEquals(
            listOf(0, 20, 0, 0, 0),
            listOf(second.copied, second.unchanged, second.failed, second.requests, second.pruned),
        )
        assertEquals(emptyList(), server.requests)
        assertEquals(keys, keys())
        assertEquals(keys.values.map { it!! }.sorted(), listed())

        val all = copy(all = true)

        assertEquals(0, all.exitCode)
        assertEquals(listOf(0, 20, 0, 20), listOf(all.copied, all.unchanged, all.failed, all.requests))
        assertEquals(20, server.requests.size)
        assertEquals(keys, keys())
        assertEquals(keys.values.map { it!! }.sorted(), listed())
    }

    // -----------------------------------------------------------------------------------------
    // I3: what makes a student be fetched again
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a changed picture gets a new key in the all mode and the old object goes`() {
        copy()
        val old = keys().getValue(91003)!!
        server.variants[91003] = 1

        val result = copy(all = true)

        assertEquals(listOf(1, 19, 1, 0), listOf(result.copied, result.unchanged, result.pruned, result.exitCode))
        val new = keys().getValue(91003)!!
        assertNotEquals(old, new)
        assertEquals(expectedKey(91003), new)
        assertNull(store.read(old))
        assertContentEquals(server.iconBytes(91003), store.read(new))
        assertEquals(20, listed().size)
    }

    @Test
    fun `a corrected source address is fetched again in the default mode`() {
        copy()
        val key = keys().getValue(91004)
        val moved = "${server.baseUrl}/other/91004.webp"
        server.answer("/other/91004.webp") { server.serveIcon(it, 91004) }
        correctSource(91004, moved)
        server.requests.clear()

        val result = copy()

        assertEquals(listOf("/other/91004.webp"), server.requests)
        // Same picture: only image_copied_from moves.
        assertEquals(listOf(0, 20, 1, 0), listOf(result.copied, result.unchanged, result.requests, result.exitCode))
        assertEquals(key, row(91004).imageKey)
        assertEquals(moved, row(91004).imageCopiedFrom)

        server.requests.clear()
        assertEquals(0, copy().requests)
    }

    @Test
    fun `a student whose object is gone is fetched again`() {
        copy()
        val keys = keys()
        store.delete(keys.getValue(91005)!!)
        server.requests.clear()

        val result = copy()

        assertEquals(listOf(server.iconPath(91005)), server.requests)
        assertEquals(listOf(1, 19, 0), listOf(result.copied, result.unchanged, result.exitCode))
        assertEquals(keys, keys())
        assertNotNull(store.read(keys.getValue(91005)!!))
    }

    @Test
    fun `other objects of a student go without a request, and the folder then works as a file source`(
        @TempDir second: Path,
    ) {
        copy()
        val keys = keys()
        val stray = AssetKeys.studentIcon(91011, TestWebp.bytes(91011, 7))
        val old = AssetKeys.studentIcon(91012, TestWebp.bytes(91012, 3))
        store.put(stray, TestWebp.bytes(91011, 7), ImageCheck.CONTENT_TYPE)
        store.put(old, TestWebp.bytes(91012, 3), ImageCheck.CONTENT_TYPE)
        server.requests.clear()

        val pruning = copy()

        assertEquals(listOf(0, 2, 0), listOf(pruning.requests, pruning.pruned, pruning.exitCode))
        assertEquals(emptyList(), server.requests)
        assertEquals(keys.values.map { it!! }.sorted(), listed())

        // The fallback: the store's objects/ folder as a file: source, into a new store.
        val newStore = LocalFolderAssetStore(second)
        val fallback =
            copier.run(
                store = newStore,
                source =
                    StudentIconSources.open(
                        iconProperties.copy(source = root.resolve("objects").toUri().toString()),
                    ),
            )

        assertEquals(0, fallback.exitCode, fallback.toString())
        assertEquals(listOf(20, 0, 0), listOf(fallback.copied, fallback.requests, fallback.failed))
        assertEquals(emptyList(), server.requests)
        assertEquals(keys, keys())
        assertEquals(keys.values.map { it!! }.sorted(), listed(newStore))
    }

    // -----------------------------------------------------------------------------------------
    // I2: one student's failure
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a web page instead of an icon fails that student only`() {
        server.answerPage(server.iconPath(91006))

        val result = copy()

        assertEquals(2, result.exitCode)
        assertEquals(listOf(91006), result.failures(StudentIconFailureReason.NOT_WEBP))
        assertEquals(listOf(19, 1, 20), listOf(result.copied, result.failed, result.requests))
        val keys = keys()
        assertNull(keys.getValue(91006))
        assertEquals(19, keys.values.count { it != null })
        assertNull(row(91006).imageCopiedFrom)
    }

    @Test
    fun `every content failure fails its student only and keeps an existing key`() {
        copy()
        val before = keys()
        server.answerPage(server.iconPath(91006))
        server.answer(server.iconPath(91007), 404, "text/plain", "missing".toByteArray())
        server.answer(server.iconPath(91008)) {
            it.responseHeaders.add("Location", server.iconUrl(91001))
            IconServer.respond(it, 302, null, ByteArray(0))
        }
        server.answer(server.iconPath(91009), 200, "image/png", TestWebp.bytes(91009))
        server.answer(server.iconPath(91010), 200, "image/webp", "<!doctype html>".toByteArray())
        server.requests.clear()

        val result = copy(all = true)

        assertEquals(2, result.exitCode)
        assertEquals(listOf(91006, 91009), result.failures(StudentIconFailureReason.NOT_WEBP))
        assertEquals(listOf(91007, 91008), result.failures(StudentIconFailureReason.HTTP_STATUS))
        assertEquals(listOf(91010), result.failures(StudentIconFailureReason.BAD_SIGNATURE))
        assertEquals(listOf(0, 15, 5, 20), listOf(result.copied, result.unchanged, result.failed, result.requests))
        assertEquals(before, keys())
        assertEquals(before.values.map { it!! }.sorted(), listed())
        assertEquals(20, server.requests.size, "the redirect was not followed")
    }

    @Test
    fun `a source on another host, port or scheme is not requested`() {
        val port = server.baseUrl.substringAfterLast(':')
        correctSource(91007, "http://localhost:$port/images/student/icon/91007.webp")
        correctSource(91008, "http://127.0.0.1:1/images/student/icon/91008.webp")
        correctSource(91009, "https://127.0.0.1:$port/images/student/icon/91009.webp")
        correctSource(91010, "http://user@127.0.0.1:$port/images/student/icon/91010.webp")

        val result = copy()

        assertEquals(2, result.exitCode)
        assertEquals(listOf(91007, 91008, 91009, 91010), result.failures(StudentIconFailureReason.SOURCE_NOT_ALLOWED))
        assertEquals(16, result.requests)
        for (id in listOf(91007, 91008, 91009, 91010)) {
            assertTrue(server.iconPath(id) !in server.requests, "no request for $id")
            assertNull(keys().getValue(id))
        }
    }

    @Test
    fun `a manual student without a source is noSource and no failure`() {
        dsl.execute(
            "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global, " +
                "created_at, updated_at) values (99001, 'manual', '수동학생01', 'striker', 'mystic', 'light', true, false, now(), now())",
        )

        val result = copy()

        assertEquals(0, result.exitCode)
        assertEquals(listOf(20, 1, 0, 20), listOf(result.copied, result.noSource, result.failed, result.requests))
        assertNull(keys().getValue(99001))
    }

    // -----------------------------------------------------------------------------------------
    // I4: block signals
    // -----------------------------------------------------------------------------------------

    @Test
    fun `five block signals in a row stop the run`() {
        server.answerAll(STUDENT_IDS, 403)

        val result = copy()

        assertEquals(1, result.exitCode)
        assertEquals(5, result.requests)
        assertEquals(5, server.requests.size)
        assertEquals(STUDENT_IDS.take(5), result.failures(StudentIconFailureReason.HTTP_BLOCKED))
        assertTrue("block signals in a row" in result.error!!, result.error)
        assertTrue(keys().values.all { it == null })
    }

    @Test
    fun `a content failure starts the block signal count again`() {
        server.answerAll(STUDENT_IDS.take(4), 403)
        server.answerPage(server.iconPath(STUDENT_IDS[4]))
        server.answerAll(STUDENT_IDS.subList(5, 9), 429)

        val result = copy()

        assertEquals(2, result.exitCode, result.error)
        assertEquals(20, result.requests)
        assertEquals(8, result.failures(StudentIconFailureReason.HTTP_BLOCKED).size)
        assertEquals(listOf(STUDENT_IDS[4]), result.failures(StudentIconFailureReason.NOT_WEBP))
        assertEquals(11, result.copied)
    }

    @Test
    fun `content failures never stop the run`() {
        STUDENT_IDS.take(6).forEach { server.answerPage(server.iconPath(it)) }

        val result = copy()

        assertEquals(2, result.exitCode)
        assertEquals(listOf(14, 6, 20), listOf(result.copied, result.failed, result.requests))
        assertEquals(STUDENT_IDS.take(6), result.failures(StudentIconFailureReason.NOT_WEBP))
    }

    @Test
    fun `a result without a request neither raises nor resets the block signal count`() {
        copy()
        val keys = keys()
        // The default mode fetches only these again: their objects are gone. All are blocked.
        val blocked = listOf(91001, 91003, 91005, 91007, 91009, 91011)
        blocked.forEach { store.delete(keys.getValue(it)!!) }
        server.answerAll(blocked, 403)
        // In between, no request: unchanged (91002, 91008), sourceNotAllowed (91004), noSource (91006).
        correctSource(91004, "http://127.0.0.1:1/images/student/icon/91004.webp")
        dsl.execute("update students set image_source_url = null where id = 91006")
        server.requests.clear()

        val result = copy()

        assertEquals(1, result.exitCode, result.toString())
        assertTrue("block signals in a row" in result.error!!, result.error)
        assertEquals(5, result.requests)
        assertEquals(blocked.take(5).map { server.iconPath(it) }, server.requests)
        assertEquals(blocked.take(5), result.failures(StudentIconFailureReason.HTTP_BLOCKED))
        assertEquals(listOf(91004), result.failures(StudentIconFailureReason.SOURCE_NOT_ALLOWED))
        assertEquals(listOf(2, 1), listOf(result.unchanged, result.noSource))
    }

    @Test
    fun `file source failures never stop the run`(
        @TempDir folder: Path,
    ) {
        val icons = folder.resolve("students/icon").createDirectories()
        val file = { id: Int -> icons.resolve(expectedKey(id).substringAfterLast('/')) }
        STUDENT_IDS.forEach { file(it).writeBytes(server.iconBytes(it)) }
        val source = FileImageSource(folder, DataSize.ofMegabytes(1))
        // The source has read the names; reading the first six files now fails (ioError, no request).
        STUDENT_IDS.take(6).forEach { file(it).deleteExisting() }

        val result = copy(source = source)

        assertEquals(2, result.exitCode, result.error)
        assertNull(result.error)
        assertEquals(STUDENT_IDS.take(6), result.failures(StudentIconFailureReason.IO_ERROR))
        assertEquals(listOf(14, 6, 0), listOf(result.copied, result.failed, result.requests))
        assertEquals(emptyList(), server.requests)
    }

    // -----------------------------------------------------------------------------------------
    // Takedown: the flag in the database and STOP
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a takedown flag over the prefix stops the run before any request`() {
        copy()
        val keys = keys()
        val listing = listed()

        for (scope in listOf("students/icon/", "students/", "")) {
            dsl.execute("truncate table operation_flags")
            flag(scope)
            server.requests.clear()

            val result = copy(all = true)

            assertEquals(1, result.exitCode, scope)
            assertEquals(0, result.requests, scope)
            assertEquals(emptyList(), server.requests, scope)
            assertTrue("taken down" in result.error!!, result.error)
            assertEquals(keys, keys(), scope)
            assertEquals(listing, listed(), scope)

            // Everything is copied, so in the default mode only the start check stops the run.
            val defaultRun = copy()

            assertEquals(1, defaultRun.exitCode, scope)
            assertEquals(listOf(0, 0, 0), listOf(defaultRun.requests, defaultRun.unchanged, defaultRun.pruned), scope)
            assertEquals(emptyList(), server.requests, scope)
            assertTrue("taken down" in defaultRun.error!!, defaultRun.error)
            assertEquals(keys, keys(), scope)
            assertEquals(listing, listed(), scope)
        }

        // Another prefix's flag does not cover student icons, and `_` in a scope is no wildcard.
        for (scope in listOf("students/portrait/", "students_icon/", "students/ico_/")) {
            dsl.execute("truncate table operation_flags")
            flag(scope)
            server.requests.clear()

            val other = copy(all = true)

            assertEquals(0, other.exitCode, "$scope: ${other.error}")
            assertEquals(20, other.requests, scope)
        }
    }

    @Test
    fun `a STOP file alone stops the run`() {
        root.resolve("STOP").createFile()

        val result = copy()

        assertEquals(1, result.exitCode)
        assertEquals(0, result.requests)
        assertEquals(emptyList(), server.requests)
        assertTrue("STOP" in result.error!!, result.error)
    }

    @Test
    fun `a takedown during the run stops it at the next update`() {
        server.onRequest = { _, number -> if (number == 5) flag("students/icon/") }

        val result = copy()

        assertEquals(1, result.exitCode)
        assertTrue("taken down" in result.error!!, result.error)
        assertEquals(5, result.requests)
        assertEquals(5, server.requests.size)
        assertEquals(4, result.copied)
        // The update found the flag, so the fifth student is no sourceChanged failure.
        assertEquals(emptyList(), result.failures)
        val keys = keys()
        assertEquals(STUDENT_IDS.take(4), keys.filterValues { it != null }.keys.toList())
    }

    @Test
    fun `a takedown is read again right before the next request`() {
        // The fifth student fails on its content, so no update sees the flag set during its request.
        server.answerPage(server.iconPath(STUDENT_IDS[4]))
        server.onRequest = { _, number -> if (number == 5) flag("students/icon/") }

        val result = copy()

        assertEquals(1, result.exitCode)
        assertTrue("taken down" in result.error!!, result.error)
        assertEquals(5, result.requests)
        assertEquals(5, server.requests.size)
        assertEquals(4, result.copied)
        assertEquals(listOf(STUDENT_IDS[4]), result.failures(StudentIconFailureReason.NOT_WEBP))
        assertEquals(1, result.failed)
    }

    // -----------------------------------------------------------------------------------------
    // sourceChanged: the row changed while its icon was fetched
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a row whose source changes during the request is left as it is`() {
        copy()
        val before = keys()
        val moved = "${server.baseUrl}/moved/91008.webp"
        server.variants[91008] = 1
        server.onRequest = { path, _ ->
            if (path ==
                server.iconPath(91008)
            ) {
                dsl.execute("update students set image_source_url = ? where id = 91008", moved)
            }
        }

        val result = copy(all = true)

        assertEquals(2, result.exitCode)
        assertEquals(listOf(91008), result.failures(StudentIconFailureReason.SOURCE_CHANGED))
        assertEquals(listOf(0, 19), listOf(result.copied, result.unchanged))
        val row = row(91008)
        assertEquals(moved, row.imageSourceUrl)
        assertEquals(before.getValue(91008), row.imageKey)
        assertEquals(server.iconUrl(91008), row.imageCopiedFrom)
        // Neither object is removed: the old one is still the row's, the new one is left for the next run.
        assertNotNull(store.read(before.getValue(91008)!!))
        assertNotNull(store.read(expectedKey(91008)))
        assertEquals(before, keys())
    }

    @Test
    fun `a row whose key changes during the request is left as it is`() {
        copy()
        val before = keys()
        val other = "students/icon/91009-000000000000.webp"
        server.variants[91009] = 1
        server.onRequest = { path, _ ->
            if (path == server.iconPath(91009)) dsl.execute("update students set image_key = ? where id = 91009", other)
        }

        val result = copy(all = true)

        assertEquals(2, result.exitCode)
        assertEquals(listOf(91009), result.failures(StudentIconFailureReason.SOURCE_CHANGED))
        assertEquals(other, row(91009).imageKey)
        assertNotNull(store.read(before.getValue(91009)!!))
    }

    @Test
    fun `an update of image_copied_from alone is compared and set the same way`() {
        copy()
        val other = "students/icon/91010-000000000000.webp"
        server.answer("/other/91010.webp") {
            dsl.execute("update students set image_key = ? where id = 91010", other)
            server.serveIcon(it, 91010)
        }
        correctSource(91010, "${server.baseUrl}/other/91010.webp")

        val result = copy()

        assertEquals(2, result.exitCode)
        assertEquals(listOf(91010), result.failures(StudentIconFailureReason.SOURCE_CHANGED))
        assertEquals(other, row(91010).imageKey)
        assertEquals(server.iconUrl(91010), row(91010).imageCopiedFrom)
    }

    // -----------------------------------------------------------------------------------------
    // Pruning without a compare-and-set: the row is read again first
    // -----------------------------------------------------------------------------------------

    @Test
    fun `an unchanged student whose row another run moved keeps the object the row now names`() {
        copy()
        val before = keys()
        // Another run's object for 91002, already in the listing this run reads.
        val other = AssetKeys.studentIcon(91002, TestWebp.bytes(91002, 5))
        store.put(other, TestWebp.bytes(91002, 5), ImageCheck.CONTENT_TYPE)
        // 91001 is fetched again; while it is, the other run points 91002's row at its object.
        store.delete(before.getValue(91001)!!)
        server.onRequest = { path, _ ->
            if (path == server.iconPath(91001)) dsl.execute("update students set image_key = ? where id = 91002", other)
        }
        server.requests.clear()

        val result = copy()

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(listOf(server.iconPath(91001)), server.requests)
        assertEquals(listOf(1, 19, 0), listOf(result.copied, result.unchanged, result.pruned))
        assertEquals(other, row(91002).imageKey)
        assertContentEquals(TestWebp.bytes(91002, 5), store.read(other))
        assertNotNull(store.read(before.getValue(91002)!!), "left for the next run")
    }

    @Test
    fun `a fetched student whose row moves during the request keeps the object the row now names`() {
        copy()
        val before = keys()
        val other = AssetKeys.studentIcon(91003, TestWebp.bytes(91003, 5))
        store.put(other, TestWebp.bytes(91003, 5), ImageCheck.CONTENT_TYPE)
        // Same picture, same source: no update, only the pruning, which must see the new row.
        server.onRequest = { path, _ ->
            if (path == server.iconPath(91003)) dsl.execute("update students set image_key = ? where id = 91003", other)
        }

        val result = copy(all = true)

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(listOf(0, 20, 0, 20), listOf(result.copied, result.unchanged, result.pruned, result.requests))
        assertEquals(other, row(91003).imageKey)
        assertContentEquals(TestWebp.bytes(91003, 5), store.read(other))
        assertNotNull(store.read(before.getValue(91003)!!), "left for the next run")
    }

    // -----------------------------------------------------------------------------------------
    // Run failures: the store and the source setting
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a store that fails to write fails the run and keeps the student's key`() {
        copy()
        val before = keys()
        server.variants[91002] = 1
        val failing =
            object : AssetStore by store {
                override fun put(
                    key: String,
                    bytes: ByteArray,
                    contentType: String,
                ): Unit = throw AssetStoreException("disk full")
            }

        val result = copy(all = true, store = failing)

        assertEquals(1, result.exitCode)
        assertTrue("disk full" in result.error!!, result.error)
        assertEquals(2, result.requests)
        assertEquals(before, keys())
    }

    @Test
    fun `a store that cannot be written fails the run before any request`(
        @TempDir folder: Path,
    ) {
        val file = folder.resolve("a-file")
        file.writeText("x")

        val result = copy(store = LocalFolderAssetStore(file))

        assertEquals(1, result.exitCode)
        assertEquals(0, result.requests)
        assertEquals(emptyList(), server.requests)
        assertTrue("asset store" in result.error!!, result.error)
    }

    @Test
    fun `an unknown source setting or a missing folder fails the run before any request`(
        @TempDir folder: Path,
    ) {
        for (setting in listOf("ftp://example.test/icons/", "file:" + folder.resolve("nothing-here").toString())) {
            val copier =
                StudentArtCopier(dsl, assetsProperties, iconProperties.copy(source = setting), importProperties)

            val result = copier.run(store = store)

            assertEquals(1, result.exitCode, setting)
            assertEquals(0, result.requests)
            assertTrue("mollu.student-icons.source" in result.error!! || "not a folder" in result.error!!, result.error)
        }
        assertEquals(emptyList(), server.requests)
    }

    // -----------------------------------------------------------------------------------------
    // The file: source
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a file source with two files for a student is ambiguousFile, with none fileMissing`(
        @TempDir folder: Path,
    ) {
        val icons = folder.resolve("students/icon").createDirectories()
        for (id in STUDENT_IDS - 91013) {
            icons
                .resolve(
                    AssetKeys.studentIcon(id, server.iconBytes(id)).substringAfterLast('/'),
                ).writeBytes(server.iconBytes(id))
        }
        icons
            .resolve(
                AssetKeys.studentIcon(91014, TestWebp.bytes(91014, 5)).substringAfterLast('/'),
            ).writeBytes(TestWebp.bytes(91014, 5))
        // Not a student's file at all.
        icons.resolve("notes.txt").writeText("x")

        val result = copy(source = FileImageSource(folder, DataSize.ofMegabytes(1)))

        assertEquals(2, result.exitCode)
        assertEquals(listOf(91013), result.failures(StudentIconFailureReason.FILE_MISSING))
        assertEquals(listOf(91014), result.failures(StudentIconFailureReason.AMBIGUOUS_FILE))
        assertEquals(listOf(18, 0), listOf(result.copied, result.requests))
        assertEquals(emptyList(), server.requests)
        // The file came from the student's source address.
        assertEquals(server.iconUrl(91001), row(91001).imageCopiedFrom)
    }

    companion object {
        val STUDENT_IDS = (91001..91020).toList()

        private val server = IconServer()

        @JvmStatic
        @DynamicPropertySource
        fun settings(registry: DynamicPropertyRegistry) {
            registry.add("mollu.import.schaledb.base-url") { server.baseUrl }
            registry.add("mollu.student-icons.http.delay") { "0" }
            registry.add("mollu.student-icons.http.connect-timeout") { "2s" }
            registry.add("mollu.student-icons.http.read-timeout") { "2s" }
        }

        @JvmStatic
        @AfterAll
        fun stopServer() = server.close()
    }
}
