package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.StudentArtKind
import mollu.archive.assets.TestWebp
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.basedata.ImportProperties
import mollu.archive.jooq.tables.references.STUDENTS
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.junit.jupiter.api.io.TempDir
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.EnumSource
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.util.unit.DataSize
import java.nio.file.Path
import kotlin.io.path.createDirectories
import kotlin.io.path.createFile
import kotlin.io.path.writeBytes
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The copy of the upper-body and full-body pictures (plan step 4b, section 7, test 3), each test once
 * per kind, against the test database, a local folder store and a stand-in for SchaleDB on
 * 127.0.0.1. No internet, no game image. What the kinds share with the icon copy (pruning without an
 * update, a store that fails) is `StudentIconCopyTest`'s.
 */
@ExtendWith(OutputCaptureExtension::class)
class StudentArtCopyTest : BaseDataDbTest() {
    @Autowired
    lateinit var copier: StudentArtCopier

    @Autowired
    lateinit var assetsProperties: AssetsProperties

    @Autowired
    lateinit var iconProperties: StudentIconsProperties

    @Autowired
    lateinit var artProperties: StudentArtProperties

    @TempDir
    lateinit var root: Path

    lateinit var store: LocalFolderAssetStore

    @BeforeEach
    fun importStudents() {
        server.reset()
        store = LocalFolderAssetStore(root)
        runImport()
    }

    private fun copy(
        kind: StudentArtKind,
        all: Boolean = false,
        store: AssetStore = this.store,
        source: StudentIconSource? = null,
    ): StudentIconCopyResult = copier.run(kind = kind, all = all, store = store, source = source)

    private fun keyColumn(kind: StudentArtKind) =
        when (kind) {
            StudentArtKind.ICON -> STUDENTS.IMAGE_KEY
            StudentArtKind.COLLECTION -> STUDENTS.COLLECTION_KEY
            StudentArtKind.PORTRAIT -> STUDENTS.PORTRAIT_KEY
        }

    private fun copiedFromColumn(kind: StudentArtKind) =
        when (kind) {
            StudentArtKind.ICON -> STUDENTS.IMAGE_COPIED_FROM
            StudentArtKind.COLLECTION -> STUDENTS.COLLECTION_COPIED_FROM
            StudentArtKind.PORTRAIT -> STUDENTS.PORTRAIT_COPIED_FROM
        }

    /** Every imported or added student's stored key of [kind], by ID. */
    private fun keys(kind: StudentArtKind): Map<Int, String?> =
        dsl
            .select(STUDENTS.ID, keyColumn(kind))
            .from(STUDENTS)
            .orderBy(STUDENTS.ID)
            .fetch()
            .associate { it.value1()!! to it.value2() }

    private fun copiedFrom(kind: StudentArtKind): Map<Int, String?> =
        dsl
            .select(STUDENTS.ID, copiedFromColumn(kind))
            .from(STUDENTS)
            .orderBy(STUDENTS.ID)
            .fetch()
            .associate { it.value1()!! to it.value2() }

    private fun listed(kind: StudentArtKind) = store.list(kind.prefix)

    private fun expectedKey(
        kind: StudentArtKind,
        id: Int,
    ) = AssetKeys.studentArt(kind, id, server.artBytes(kind, id))

    private fun flag(scope: String) {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', ?, 'test', now())",
            scope,
        )
    }

    private fun StudentIconCopyResult.failures(reason: StudentIconFailureReason): List<Int> =
        failures.filter { it.reason == reason }.map { it.studentId }

    private fun copierWith(
        art: StudentArtProperties = artProperties,
        imports: ImportProperties = importProperties,
    ) = StudentArtCopier(dsl, assetsProperties, iconProperties, imports, art)

    // -----------------------------------------------------------------------------------------
    // What is fetched, where it goes, and running again
    // -----------------------------------------------------------------------------------------

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `each student's picture is fetched from the base URL, and a second run writes nothing`(
        kind: StudentArtKind,
        output: CapturedOutput,
    ) {
        val updatedAt = dsl.select(STUDENTS.ID, STUDENTS.UPDATED_AT).from(STUDENTS).fetchMap(STUDENTS.ID)

        val first = copy(kind)

        assertEquals(0, first.exitCode, first.toString())
        assertEquals(listOf(20, 0, 0, 20), listOf(first.copied, first.unchanged, first.failed, first.requests))
        assertEquals(STUDENT_IDS.map { server.artPath(kind, it) }, server.requests)
        assertEquals(STUDENT_IDS.associateWith { expectedKey(kind, it) }, keys(kind))
        assertEquals(STUDENT_IDS.associateWith { server.artUrl(kind, it) }, copiedFrom(kind))
        assertEquals(STUDENT_IDS.map { expectedKey(kind, it) }, listed(kind))
        assertEquals(listed(kind), store.list(""), "nothing outside the kind's prefix")
        for (id in STUDENT_IDS) assertContentEquals(server.artBytes(kind, id), store.read(expectedKey(kind, id)))
        // The other kinds' columns are not touched, and neither is the base data.
        for (other in StudentArtKind.entries - kind) {
            assertTrue(keys(other).values.all { it == null }, other.value)
            assertTrue(copiedFrom(other).values.all { it == null }, other.value)
        }
        assertEquals(updatedAt, dsl.select(STUDENTS.ID, STUDENTS.UPDATED_AT).from(STUDENTS).fetchMap(STUDENTS.ID))
        assertTrue("Student ${kind.value} copy started (source HTTP" in output.all)
        assertTrue("Student ${kind.value} copy finished (copied 20, unchanged 0" in output.all)

        server.requests.clear()
        val noWrites =
            object : AssetStore by store {
                override fun put(
                    key: String,
                    bytes: ByteArray,
                    contentType: String,
                ): Unit = throw AssertionError("wrote $key again")
            }

        val second = copy(kind, store = noWrites)

        assertEquals(0, second.exitCode, second.toString())
        assertEquals(
            listOf(0, 20, 0, 0, 0),
            listOf(second.copied, second.unchanged, second.failed, second.requests, second.pruned),
        )

        val all = copy(kind, all = true, store = noWrites)

        assertEquals(0, all.exitCode, all.toString())
        assertEquals(listOf(0, 20, 0, 20), listOf(all.copied, all.unchanged, all.failed, all.requests))
    }

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `a changed base URL fetches every picture again`(kind: StudentArtKind) {
        copy(kind)
        val keys = keys(kind)

        IconServer().use { moved ->
            val imports = importProperties.copy(schaledb = ImportProperties.SchaleDb(moved.baseUrl + "/"))

            val result = copierWith(imports = imports).run(kind = kind, store = store)

            assertEquals(0, result.exitCode, result.toString())
            assertEquals(listOf(0, 20, 20), listOf(result.copied, result.unchanged, result.requests))
            assertEquals(STUDENT_IDS.map { moved.artPath(kind, it) }, moved.requests)
            assertEquals(keys, keys(kind))
            assertEquals(STUDENT_IDS.associateWith { moved.artUrl(kind, it) }, copiedFrom(kind))
        }
    }

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `only the kind's own old objects are pruned`(kind: StudentArtKind) {
        assertEquals(0, copy(StudentArtKind.ICON).exitCode)
        val icons = listed(StudentArtKind.ICON)
        val iconKeys = keys(StudentArtKind.ICON)
        val iconSources = copiedFrom(StudentArtKind.ICON)
        assertEquals(0, copy(kind).exitCode)
        val old = keys(kind).getValue(91003)!!
        val stray = AssetKeys.studentArt(kind, 91011, TestWebp.bytes(91011, 7))
        store.put(stray, TestWebp.bytes(91011, 7), ImageCheck.CONTENT_TYPE)
        server.variants[91003] = 1

        val result = copy(kind, all = true)

        assertEquals(listOf(1, 19, 2, 0), listOf(result.copied, result.unchanged, result.pruned, result.exitCode))
        assertNull(store.read(old))
        assertNull(store.read(stray))
        assertEquals(expectedKey(kind, 91003), keys(kind).getValue(91003))
        assertEquals(20, listed(kind).size)
        assertEquals(icons, listed(StudentArtKind.ICON))
        assertEquals(iconKeys, keys(StudentArtKind.ICON))
        assertEquals(iconSources, copiedFrom(StudentArtKind.ICON))
    }

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `manual students, missing students and emptied sources are not requested and keep their objects`(
        kind: StudentArtKind,
    ) {
        copy(kind)
        val keys = keys(kind)
        dsl.execute(
            "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global, " +
                "image_source_url, created_at, updated_at) values (99001, 'manual', '수동학생01', 'striker', 'mystic', " +
                "'light', true, false, ?, now(), now())",
            server.iconUrl(99001),
        )
        dsl.execute("update students set source_missing_since = now() where id = 91005")
        dsl.execute("update students set image_source_url = null where id = 91006")
        server.requests.clear()

        val result = copy(kind, all = true)

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(
            listOf(0, 18, 3, 18, 0),
            listOf(result.copied, result.unchanged, result.noSource, result.requests, result.pruned),
        )
        assertEquals((STUDENT_IDS - listOf(91005, 91006).toSet()).map { server.artPath(kind, it) }, server.requests)
        assertEquals(keys + (99001 to null), keys(kind))
        assertEquals(20, listed(kind).size)
    }

    // -----------------------------------------------------------------------------------------
    // Failures and block signals
    // -----------------------------------------------------------------------------------------

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `a response that fails a check fails that student only and keeps the key`(
        kind: StudentArtKind,
        output: CapturedOutput,
    ) {
        copy(kind)
        val before = keys(kind)
        server.answerPage(server.artPath(kind, 91006))
        server.answer(server.artPath(kind, 91007), 404, "text/plain", "missing".toByteArray())
        server.answer(server.artPath(kind, 91008)) {
            it.responseHeaders.add("Location", server.artUrl(kind, 91001))
            IconServer.respond(it, 302, null, ByteArray(0))
        }
        server.answer(server.artPath(kind, 91009), 200, "image/png", server.artBytes(kind, 91009))
        server.answer(server.artPath(kind, 91010), 200, "image/webp", "<!doctype html>".toByteArray())
        server.answer(server.artPath(kind, 91011), 200, "image/webp", ByteArray(1024 * 1024 + 1))
        server.requests.clear()

        val result = copy(kind, all = true)

        assertEquals(2, result.exitCode, result.toString())
        assertNull(result.error)
        assertEquals(listOf(91006, 91009), result.failures(StudentIconFailureReason.NOT_WEBP))
        assertEquals(listOf(91007, 91008), result.failures(StudentIconFailureReason.HTTP_STATUS))
        assertEquals(listOf(91010), result.failures(StudentIconFailureReason.BAD_SIGNATURE))
        assertEquals(listOf(91011), result.failures(StudentIconFailureReason.TOO_LARGE))
        assertTrue(
            "mollu.student-art.http.max-bytes" in result.failures.single { it.studentId == 91011 }.message,
            result.failures.toString(),
        )
        assertEquals(listOf(0, 14, 20), listOf(result.copied, result.unchanged, result.requests))
        assertEquals(20, server.requests.size, "the redirect was not followed")
        assertEquals(before, keys(kind))
        assertEquals(20, listed(kind).size)
        assertTrue("Student ${kind.value} copy: student 91006 failed (notWebp)" in output.all)
    }

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `five block signals in a row stop the run`(kind: StudentArtKind) {
        STUDENT_IDS.forEach { server.answer(server.artPath(kind, it), 403, "text/plain", "no".toByteArray()) }

        val result = copy(kind)

        assertEquals(1, result.exitCode)
        assertEquals(5, result.requests)
        assertEquals(5, server.requests.size)
        assertTrue("mollu.student-art.max-consecutive-failures" in result.error!!, result.error)
        assertTrue(keys(kind).values.all { it == null })
    }

    // -----------------------------------------------------------------------------------------
    // Takedown: the flag in the database and STOP
    // -----------------------------------------------------------------------------------------

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `a takedown over the kind's prefix stops the run before any request, another kind's does not`(
        kind: StudentArtKind,
    ) {
        for (scope in listOf(kind.prefix, "students/", "")) {
            dsl.execute("truncate table operation_flags")
            flag(scope)

            val result = copy(kind)

            assertEquals(1, result.exitCode, scope)
            assertEquals(0, result.requests, scope)
            assertEquals(emptyList(), server.requests, scope)
            assertTrue("student ${kind.value} pictures are taken down" in result.error!!, result.error)
            assertTrue(kind.prefix in result.error, result.error)
            assertEquals(emptyList(), store.list(""), scope)
        }

        dsl.execute("truncate table operation_flags")
        (StudentArtKind.entries - kind).forEach { flag(it.prefix) }

        val result = copy(kind)

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(20, result.copied)
    }

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `a takedown during the run stops it at the next update`(kind: StudentArtKind) {
        server.onRequest = { _, number -> if (number == 5) flag(kind.prefix) }

        val result = copy(kind)

        assertEquals(1, result.exitCode)
        assertTrue("taken down" in result.error!!, result.error)
        assertEquals(5, result.requests)
        assertEquals(4, result.copied)
        assertEquals(emptyList(), result.failures)
        assertEquals(STUDENT_IDS.take(4), keys(kind).filterValues { it != null }.keys.toList())
    }

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `a takedown is read again before the next student's request`(kind: StudentArtKind) {
        // The fifth student fails on its content, so no update sees the flag set during its request.
        server.answerPage(server.artPath(kind, STUDENT_IDS[4]))
        server.onRequest = { _, number -> if (number == 5) flag(kind.prefix) }

        val result = copy(kind)

        assertEquals(1, result.exitCode)
        assertTrue("taken down" in result.error!!, result.error)
        assertEquals(5, server.requests.size)
        assertEquals(4, result.copied)
    }

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `a STOP file alone stops the run`(kind: StudentArtKind) {
        root.resolve("STOP").createFile()

        val result = copy(kind)

        assertEquals(1, result.exitCode)
        assertEquals(emptyList(), server.requests)
        assertTrue("STOP" in result.error!!, result.error)
    }

    // -----------------------------------------------------------------------------------------
    // The row changed while its picture was fetched
    // -----------------------------------------------------------------------------------------

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `a source emptied or a key changed during the request leaves the row as it is`(kind: StudentArtKind) {
        copy(kind)
        val before = keys(kind)
        val sources = copiedFrom(kind)
        val other = "${kind.prefix}91009-000000000000.webp"
        server.variants[91008] = 1
        server.variants[91009] = 1
        server.onRequest = { path, _ ->
            if (path == server.artPath(kind, 91008)) {
                dsl.execute("update students set image_source_url = null where id = 91008")
            }
            if (path == server.artPath(kind, 91009)) {
                dsl
                    .update(STUDENTS)
                    .set(keyColumn(kind), other)
                    .where(STUDENTS.ID.eq(91009))
                    .execute()
            }
        }

        val result = copy(kind, all = true)

        assertEquals(2, result.exitCode, result.toString())
        assertEquals(listOf(91008, 91009), result.failures(StudentIconFailureReason.SOURCE_CHANGED))
        assertEquals(listOf(0, 18), listOf(result.copied, result.unchanged))
        assertEquals(before + (91009 to other), keys(kind))
        assertEquals(sources, copiedFrom(kind))
        assertNotNull(store.read(before.getValue(91008)!!))
        assertNotNull(store.read(before.getValue(91009)!!))
    }

    // -----------------------------------------------------------------------------------------
    // The settings and the file: source
    // -----------------------------------------------------------------------------------------

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `the command copies the kind of the art settings, with their source and all`(
        kind: StudentArtKind,
        @TempDir saved: Path,
    ) {
        val folder = saved.resolve(kind.prefix).createDirectories()
        for (id in STUDENT_IDS) {
            folder.resolve(expectedKey(kind, id).substringAfterLast('/')).writeBytes(server.artBytes(kind, id))
        }
        val settings = artProperties.copy(kind = kind.value, source = saved.toUri().toString(), all = true)

        // The command opens the configured store, so this one runs into a folder of its own.
        val assets = AssetsProperties(store = root.toUri().toString())
        val command = StudentArtCopier(dsl, assets, iconProperties, importProperties, settings)
        val first = command.runArtCommand()
        val again = command.runArtCommand()

        assertEquals(0, first.exitCode, first.toString())
        assertEquals(listOf(20, 0), listOf(first.copied, first.requests))
        assertEquals(listOf(0, 20, 0), listOf(again.copied, again.unchanged, again.exitCode))
        assertEquals(emptyList(), server.requests)
        assertEquals(STUDENT_IDS.associateWith { expectedKey(kind, it) }, keys(kind))
        assertEquals(STUDENT_IDS.associateWith { server.artUrl(kind, it) }, copiedFrom(kind))

        // all of the art settings is the default of a run of either kind.
        val fetchedAgain = copierWith(art = artProperties.copy(all = true)).run(kind = kind, store = store)

        assertEquals(listOf(20, 20, 0), listOf(fetchedAgain.requests, fetchedAgain.unchanged, fetchedAgain.exitCode))
    }

    @ParameterizedTest
    @EnumSource(names = ["COLLECTION", "PORTRAIT"])
    fun `a file source reads the kind's folder only, and a wrong setting is named`(
        kind: StudentArtKind,
        @TempDir saved: Path,
    ) {
        saved.resolve(StudentArtKind.ICON.prefix).createDirectories()
        val noFolder = copierWith(art = artProperties.copy(source = saved.toUri().toString()))

        val missing = noFolder.run(kind = kind, store = store)

        assertEquals(1, missing.exitCode)
        assertTrue("expected <folder>/${kind.prefix}" in missing.error!!, missing.error)

        val unknown =
            copierWith(
                art = artProperties.copy(source = "ftp://example.test/"),
            ).run(kind = kind, store = store)

        assertEquals(1, unknown.exitCode)
        assertTrue("unknown mollu.student-art.source" in unknown.error!!, unknown.error)

        saved.resolve(kind.prefix).createDirectories()
        val empty = copy(kind, source = FileImageSource(saved, DataSize.ofMegabytes(1), kind))

        assertEquals(STUDENT_IDS, empty.failures(StudentIconFailureReason.FILE_MISSING))
        assertEquals(emptyList(), server.requests)
    }

    // -----------------------------------------------------------------------------------------
    // The full-body picture's opaque box (V59)
    // -----------------------------------------------------------------------------------------

    private fun box(id: Int): List<Short?>? =
        dsl
            .select(STUDENTS.PORTRAIT_BOX)
            .from(STUDENTS)
            .where(STUDENTS.ID.eq(id))
            .fetchOne(STUDENTS.PORTRAIT_BOX)
            ?.toList()

    private fun servePortrait(
        id: Int,
        bytes: ByteArray,
    ) = server.answer(server.artPath(StudentArtKind.PORTRAIT, id), 200, "image/webp", bytes)

    @Test
    fun `the portrait copy stores each picture's opaque box with its key`(output: CapturedOutput) {
        val bytes = TestPortrait.webp(40, 60, PortraitBox(5, 7, 20, 30, 15))
        servePortrait(91001, bytes)

        val result = copy(StudentArtKind.PORTRAIT)

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(AssetKeys.studentArt(StudentArtKind.PORTRAIT, 91001, bytes), keys(StudentArtKind.PORTRAIT)[91001])
        assertEquals(listOf<Short?>(5, 7, 20, 30, 15), box(91001))
        assertNull(box(91002), "bytes the reader cannot decode: the key without a box")
        assertNotNull(keys(StudentArtKind.PORTRAIT)[91002])
        assertTrue("Student portrait copy: no box for student 91002" in output.all, output.all)
    }

    @Test
    fun `a new portrait key replaces the box, or clears it when the new picture has none`() {
        servePortrait(91001, TestPortrait.webp(40, 60, PortraitBox(5, 7, 20, 30, 15)))
        copy(StudentArtKind.PORTRAIT)
        assertEquals(listOf<Short?>(5, 7, 20, 30, 15), box(91001))

        servePortrait(91001, TestPortrait.webp(40, 60, PortraitBox(1, 2, 4, 4, 3)))
        assertEquals(0, copy(StudentArtKind.PORTRAIT, all = true).exitCode)
        assertEquals(listOf<Short?>(1, 2, 4, 4, 3), box(91001))

        val undecodable = TestWebp.bytes(91001, 9)
        servePortrait(91001, undecodable)
        assertEquals(0, copy(StudentArtKind.PORTRAIT, all = true).exitCode)
        assertEquals(
            AssetKeys.studentArt(StudentArtKind.PORTRAIT, 91001, undecodable),
            keys(StudentArtKind.PORTRAIT)[91001],
        )
        assertNull(box(91001), "the old box does not stay with the new key")
    }

    @Test
    fun `the upper-body copy leaves the portrait box alone`() {
        servePortrait(91001, TestPortrait.webp(40, 60, PortraitBox(5, 7, 20, 30, 15)))
        copy(StudentArtKind.PORTRAIT)

        copy(StudentArtKind.COLLECTION)

        assertEquals(listOf<Short?>(5, 7, 20, 30, 15), box(91001))
    }

    companion object {
        val STUDENT_IDS = (91001..91020).toList()

        private val server = IconServer()

        @JvmStatic
        @DynamicPropertySource
        fun settings(registry: DynamicPropertyRegistry) {
            registry.add("mollu.import.schaledb.base-url") { server.baseUrl }
            registry.add("mollu.student-art.http.delay") { "0" }
            registry.add("mollu.student-art.http.connect-timeout") { "2s" }
            registry.add("mollu.student-art.http.read-timeout") { "2s" }
            // The icon copy of the pruning test.
            registry.add("mollu.student-icons.http.delay") { "0" }
        }

        @JvmStatic
        @AfterAll
        fun stopServer() = server.close()
    }
}
