package mollu.archive.recruitment

import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.core.io.DefaultResourceLoader
import java.nio.file.Path
import kotlin.io.path.writeText
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The banner backfill command (recruitment record plan 9 step 5): refuses an unreviewed file or a
 * bad row with nothing loaded, upserts by source notice and pickup student, and keeps a corrected
 * scope. Made-up notices only.
 */
class RecruitmentBannerImportTest : TacticDbTest() {
    @Autowired
    lateinit var import: RecruitmentBannerImport

    @TempDir
    lateinit var folder: Path

    @BeforeEach
    fun empty() {
        dsl.execute("truncate recruitment_periods restart identity cascade")
    }

    private fun row(
        student: Int,
        type: String = "pickup",
        source: String = "https://example.com/notice/1",
        rerun: Boolean = false,
    ) = """{"source": "$source", "start": "2026-11-18T11:00+09:00", "end": "2026-12-02T10:59+09:00",
           "type": "$type", "rerun": $rerun, "event": null, "students": [$student], "check": "end +14 days"}"""

    private fun run(
        reviewed: Boolean,
        vararg rows: String,
    ): Int {
        val file = folder.resolve("banners.json")
        file.writeText("""{"_comment": "made up", "reviewed": $reviewed, "banners": [${rows.joinToString()}]}""")
        return import.run(file.toUri().toString())
    }

    @Test
    fun `an unreviewed file or a bad row loads nothing`() {
        assertEquals(ImportResult.EXIT_FAILED, run(false, row(STRIKER_9001)))
        assertEquals(ImportResult.EXIT_FAILED, run(true, row(STRIKER_9001), row(1, source = "https://example.com/2")))
        assertEquals(ImportResult.EXIT_FAILED, run(true, "{\"source\": 1}"))
        assertEquals(0, dsl.fetchCount(RECRUITMENT_BANNERS))
        assertEquals(0, dsl.fetchCount(RECRUITMENT_PERIODS))
    }

    @Test
    fun `a reviewed file adds the notices not loaded yet and leaves the loaded ones to the admin`() {
        assertEquals(0, run(true, row(STRIKER_9001), row(SPECIAL_20001, type = "fes")))
        assertEquals(2, dsl.fetchCount(RECRUITMENT_BANNERS))
        assertEquals(1, dsl.fetchCount(RECRUITMENT_PERIODS))
        assertEquals(
            listOf("regular", "special"),
            dsl
                .select(
                    RECRUITMENT_BANNERS.STACK_SCOPE,
                ).from(RECRUITMENT_BANNERS)
                .orderBy(RECRUITMENT_BANNERS.ID)
                .fetch {
                    it.value1()
                },
        )
        // The admin corrects a loaded banner's pickup student and scope.
        dsl.execute(
            "update recruitment_banners set pickup_student_id = $STRIKER_10001, stack_scope = 'none' " +
                "where pickup_student_id = $STRIKER_9001",
        )

        // A run again with the loaded notice changed and a new notice: only the new notice is added,
        // and the admin's corrections stay, with no duplicate.
        assertEquals(
            0,
            run(
                true,
                row(STRIKER_9001, rerun = true),
                row(SPECIAL_20001, type = "fes"),
                row(STRIKER_9001, source = "https://example.com/2"),
            ),
        )
        assertEquals(3, dsl.fetchCount(RECRUITMENT_BANNERS))
        val corrected =
            dsl
                .selectFrom(
                    RECRUITMENT_BANNERS,
                ).where(RECRUITMENT_BANNERS.SOURCE_URL.eq("https://example.com/notice/1"))
        assertEquals(
            listOf(STRIKER_10001, SPECIAL_20001),
            corrected.orderBy(RECRUITMENT_BANNERS.ID).fetch {
                it.pickupStudentId
            },
        )
        assertEquals(listOf("none", "special"), corrected.orderBy(RECRUITMENT_BANNERS.ID).fetch { it.stackScope })
        assertEquals(false, corrected.orderBy(RECRUITMENT_BANNERS.ID).fetch { it.rerun }.first())
    }

    @Test
    fun `the shipped banner file reads`() {
        val bytes =
            DefaultResourceLoader()
                .getResource(
                    RecruitmentBannerImport.LOCATION,
                ).inputStream
                .use { it.readBytes() }
        val file = RecruitmentBannerImport.parse(bytes)
        assertTrue(file.banners.isNotEmpty())
        assertTrue(file.banners.all { it.source.startsWith("https://") && it.start.isBefore(it.end) })
        // No period over 60 days (an event with no end would give one).
        assertEquals(emptyList(), file.banners.filter { it.end.isAfter(it.start.plusDays(60)) }.map { it.source })
    }
}
