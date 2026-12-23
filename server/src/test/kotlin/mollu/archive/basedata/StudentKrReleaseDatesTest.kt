package mollu.archive.basedata

import mollu.archive.jooq.tables.references.STUDENT_KR_RELEASE_DATES
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.time.LocalDate
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The stored Korean release dates (spec 8 `releasedOn`, V66): the table's checks and the import. */
class StudentKrReleaseDatesTest : BaseDataDbTest() {
    @Test
    fun `the table refuses an unknown student and a source that is not https`() {
        runImport()
        refused("student_kr_release_dates_student_id_fkey") { insert(99999, "https://example.com/notice/1") }
        refused("student_kr_release_dates_source_url_check") { insert(91001, "http://example.com/notice/1") }
        refused("student_kr_release_dates_source_url_check") { insert(91001, "example.com/notice/1") }
    }

    @Test
    fun `a re-import keeps the stored dates`() {
        runImport()
        insert(91001, "https://example.com/notice/1")
        runImport()
        val rows = dsl.selectFrom(STUDENT_KR_RELEASE_DATES).fetch()
        assertEquals(listOf(91001), rows.map { it.studentId })
        assertEquals(LocalDate.parse("2024-05-05"), rows.single().releasedOn)
        assertEquals("https://example.com/notice/1", rows.single().sourceUrl)
    }

    /**
     * V67 holds the 68 rows of the research list's "Dates to store" and "Launch roster by the user's
     * statement", each once and guarded by its own id.
     */
    @Test
    fun `the data migration stores 68 students, each once, with a date and an https source`() {
        val sql = javaClass.getResource("/db/migration/V67__student_kr_release_dates_data.sql")!!.readText()
        val row =
            Regex(
                """select (\d+), date '(\d{4}-\d{2}-\d{2})', '([^']+)' """ +
                    """where exists \(select 1 from students where id = (\d+)\);""",
            )
        val rows =
            row
                .findAll(sql)
                .map { it.groupValues }
                .toList()
        val inserts = Regex("""^insert into student_kr_release_dates """, RegexOption.MULTILINE)
        assertEquals(68, inserts.findAll(sql).count())
        assertEquals(68, rows.size)
        assertEquals(68, rows.map { it[1] }.toSet().size)
        rows.forEach { (_, id, day, url, guard) ->
            assertEquals(id, guard)
            LocalDate.parse(day)
            assertTrue(url.startsWith("https://") && url.length <= 500, url)
        }
    }

    private fun insert(
        student: Int,
        sourceUrl: String,
    ) {
        dsl
            .insertInto(STUDENT_KR_RELEASE_DATES)
            .set(STUDENT_KR_RELEASE_DATES.STUDENT_ID, student)
            .set(STUDENT_KR_RELEASE_DATES.RELEASED_ON, LocalDate.parse("2024-05-05"))
            .set(STUDENT_KR_RELEASE_DATES.SOURCE_URL, sourceUrl)
            .execute()
    }

    private fun refused(
        constraint: String,
        write: () -> Unit,
    ) {
        val error = assertThrows<RuntimeException>(constraint) { write() }
        val messages = generateSequence<Throwable>(error) { it.cause }.joinToString(" | ") { it.message.orEmpty() }
        assertContains(messages, constraint)
    }
}
