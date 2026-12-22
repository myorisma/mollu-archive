package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.StudentArtKind
import mollu.archive.assets.TestWebp
import mollu.archive.basedata.BaseDataCli
import mollu.archive.basedata.BaseDataCommand
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.jooq.tables.references.STUDENTS
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.extension.ExtendWith
import org.junit.jupiter.api.io.TempDir
import org.postgresql.util.PSQLException
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import java.nio.file.Path
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * `fill-portrait-boxes` (V59): the boxes of full-body pictures already in the store, against the test
 * database and a temporary local folder store with made-up pictures. Also the column's own rules.
 */
@ExtendWith(OutputCaptureExtension::class)
class PortraitBoxFillTest : BaseDataDbTest() {
    @Autowired
    lateinit var filler: PortraitBoxFiller

    @TempDir
    lateinit var root: Path

    lateinit var store: LocalFolderAssetStore

    @BeforeEach
    fun students() {
        store = LocalFolderAssetStore(root)
        runImport()
    }

    /** Stores [bytes] as [id]'s full-body picture and names it in the row; returns the key. */
    private fun portrait(
        id: Int,
        bytes: ByteArray,
    ): String {
        val key = AssetKeys.studentArt(StudentArtKind.PORTRAIT, id, bytes)
        store.put(key, bytes, ImageCheck.CONTENT_TYPE)
        dsl
            .update(STUDENTS)
            .set(STUDENTS.PORTRAIT_KEY, key)
            .where(STUDENTS.ID.eq(id))
            .execute()
        return key
    }

    private fun box(id: Int): List<Short?>? =
        dsl
            .select(STUDENTS.PORTRAIT_BOX)
            .from(STUDENTS)
            .where(STUDENTS.ID.eq(id))
            .fetchOne(STUDENTS.PORTRAIT_BOX)
            ?.toList()

    private fun setBox(
        id: Int,
        vararg value: Short,
    ) = dsl
        .update(STUDENTS)
        .set(STUDENTS.PORTRAIT_BOX, value.map { it as Short? }.toTypedArray())
        .where(STUDENTS.ID.eq(id))
        .execute()

    private fun takeDown(scope: String) {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', ?, 'test', now())",
            scope,
        )
    }

    /** A store that records what is read. */
    private fun recording(reads: MutableList<String>): AssetStore =
        object : AssetStore by store {
            override fun read(key: String): ByteArray? = store.read(key).also { reads += key }
        }

    @Test
    fun `missing boxes are filled, a box that is there stays, and a second run reads nothing`() {
        portrait(91001, TestPortrait.webp(40, 60, PortraitBox(5, 7, 20, 30, 15)))
        portrait(91002, TestPortrait.webp(40, 60, PortraitBox(1, 1, 10, 10, 6)))
        portrait(91003, TestPortrait.webp(40, 60, PortraitBox(2, 2, 8, 8, 6)))
        setBox(91003, 9, 9, 9, 9, 9)

        val first = filler.run(store)

        assertEquals(0, first.exitCode, first.toString())
        assertEquals(listOf(2, 1), listOf(first.filled, first.unchanged), first.toString())
        assertEquals(listOf<Short?>(5, 7, 20, 30, 15), box(91001))
        assertEquals(listOf<Short?>(1, 1, 10, 10, 6), box(91002))
        assertEquals(listOf<Short?>(9, 9, 9, 9, 9), box(91003), "a box that is there stays")
        assertTrue((91004..91020).all { box(it) == null }, "no key, no box")

        val reads = mutableListOf<String>()
        val second = filler.run(recording(reads))

        assertEquals(0, second.exitCode, second.toString())
        assertEquals(listOf(0, 3), listOf(second.filled, second.unchanged))
        assertEquals(emptyList(), reads)
    }

    @Test
    fun `a picture that cannot be measured is a failure and keeps no box`(output: CapturedOutput) {
        portrait(91001, TestWebp.bytes(91001))
        dsl
            .update(STUDENTS)
            .set(STUDENTS.PORTRAIT_KEY, "students/portrait/91002-0123456789ab.webp")
            .where(STUDENTS.ID.eq(91002))
            .execute()
        portrait(91003, TestPortrait.webp(40, 60, PortraitBox(2, 2, 8, 8, 6)))

        val result = filler.run(store)

        assertEquals(2, result.exitCode, result.toString())
        assertEquals(listOf(91001, 91002), result.failed)
        assertEquals(1, result.filled)
        assertNull(box(91001))
        assertNull(box(91002))
        assertEquals(listOf<Short?>(2, 2, 8, 8, 6), box(91003))
        assertTrue("Portrait box fill: student 91001" in output.all, output.all)
    }

    @Test
    fun `a store that fails mid-run reports what was already filled`(output: CapturedOutput) {
        portrait(91001, TestPortrait.webp(40, 60, PortraitBox(5, 7, 20, 30, 15)))
        val broken = portrait(91002, TestPortrait.webp(40, 60, PortraitBox(1, 1, 10, 10, 6)))
        portrait(91003, TestPortrait.webp(40, 60, PortraitBox(2, 2, 8, 8, 6)))
        val failing =
            object : AssetStore by store {
                override fun read(key: String): ByteArray? =
                    if (key == broken) throw AssetStoreException("read failed") else store.read(key)
            }

        val result = filler.run(failing)

        assertEquals(1, result.exitCode, result.toString())
        assertEquals(1, result.filled, result.toString())
        assertEquals(listOf<Short?>(5, 7, 20, 30, 15), box(91001))
        assertNull(box(91003), "the run stops at the failing read")
        assertTrue("Portrait box fill failed: asset store: read failed (filled 1," in output.all, output.all)
    }

    @Test
    fun `a taken-down prefix stops the fill before any read`() {
        portrait(91001, TestPortrait.webp(40, 60, PortraitBox(5, 7, 20, 30, 15)))
        takeDown("students/portrait/")
        val reads = mutableListOf<String>()

        val result = filler.run(recording(reads))

        assertEquals(1, result.exitCode, result.toString())
        assertEquals(0, result.filled)
        assertNull(box(91001))
        assertEquals(emptyList(), reads)
    }

    @Test
    fun `the command name runs the fill`() {
        assertEquals(BaseDataCommand.FILL_PORTRAIT_BOXES, BaseDataCli.parse(arrayOf("fill-portrait-boxes")))
    }

    @Test
    fun `clearing the key by hand clears the box`() {
        portrait(91001, TestPortrait.webp(40, 60, PortraitBox(5, 7, 20, 30, 15)))
        setBox(91001, 5, 7, 20, 30, 15)

        dsl.execute("update students set portrait_key = null, portrait_copied_from = null where id = 91001")

        assertNull(box(91001))
    }

    @Test
    fun `the column takes only four values with a positive size`() {
        // With a key: without one the box is cleared before the check sees it.
        dsl.execute(
            "update students set portrait_key = 'students/portrait/91001-0123456789ab.webp', " +
                "portrait_box = '{0,0,1,1,0}' where id = 91001",
        )
        assertEquals(listOf<Short?>(0, 0, 1, 1, 0), box(91001))
        for (bad in listOf(
            "{1,2,3,4}",
            "{1,2,3,4,5,6}",
            "{1,2,0,4,1}",
            "{1,2,3,-1,1}",
            "{-1,2,3,4,1}",
            "{1,2,3,4,-1}",
            "{1,null,3,4,1}",
        )) {
            val error =
                assertThrows<RuntimeException>(bad) {
                    dsl.execute("update students set portrait_box = '$bad' where id = 91001")
                }
            val cause = generateSequence<Throwable>(error) { it.cause }.filterIsInstance<PSQLException>().first()
            assertEquals("students_portrait_box_check", cause.serverErrorMessage?.constraint, bad)
        }
    }
}
