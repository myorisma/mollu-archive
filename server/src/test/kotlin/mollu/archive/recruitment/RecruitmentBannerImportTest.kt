package mollu.archive.recruitment

import mollu.archive.account.Role
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.SPECIAL_20002
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.core.io.DefaultResourceLoader
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.put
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

    /** A row of an old-rule period (before 2026-11-10), where points and exchanges apply; [pool] null: no field. */
    private fun oldRow(
        student: Int,
        type: String,
        source: String,
        pool: String? = null,
    ) = """{"source": "$source", "start": "2026-10-27T11:00+09:00", "end": "2026-11-10T10:59+09:00",
           "type": "$type", "rerun": false, "event": null, "students": [$student]
           ${if (pool == null) "" else """, "pool": "$pool""""}}"""

    private fun periodOf(student: Int): Long =
        dsl.fetchValue(RECRUITMENT_BANNERS.PERIOD_ID, RECRUITMENT_BANNERS.PICKUP_STUDENT_ID.eq(student))!!

    private fun bannerOf(student: Int): Long =
        dsl.fetchValue(RECRUITMENT_BANNERS.ID, RECRUITMENT_BANNERS.PICKUP_STUDENT_ID.eq(student))!!

    @Test
    fun `a 리콜렉트 run of the same times is its own period, with its own points and exchange choices`() {
        assertEquals(
            0,
            run(
                true,
                oldRow(STRIKER_9001, "pickup", "https://example.com/notice/1"),
                oldRow(SPECIAL_20001, "recollect", "https://example.com/notice/2", "recollect"),
                oldRow(SPECIAL_20002, "recollect", "https://example.com/notice/2", "recollect"),
            ),
        )
        assertEquals(2, dsl.fetchCount(RECRUITMENT_PERIODS))
        val main = periodOf(STRIKER_9001)
        val recollect = periodOf(SPECIAL_20001)
        assertTrue(main != recollect)
        assertEquals(recollect, periodOf(SPECIAL_20002))
        assertEquals("recollect", dsl.fetchValue(RECRUITMENT_PERIODS.POOL, RECRUITMENT_PERIODS.ID.eq(recollect)))

        val member = memberSessionCookie(insertMember("pool-subject"), Role.MEMBER)

        fun put(
            path: String,
            body: String,
        ) = mockMvc.put("/api/v1/me/recruitment/$path") {
            cookie(member)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }
        put("records/${bannerOf(STRIKER_9001)}", """{"gemPulls": 250}""").andExpect { status { isOk() } }
        put("records/${bannerOf(SPECIAL_20001)}", """{"gemPulls": 150}""").andExpect { status { isOk() } }
        put("records/${bannerOf(SPECIAL_20002)}", """{"gemPulls": 60}""").andExpect { status { isOk() } }
        put("periods/$main/exchanges", """{"students": []}""").andExpect {
            status { isOk() }
            jsonPath("$.points") { value(250) }
            jsonPath("$.pickups.length()") { value(1) }
            jsonPath("$.pickups[0].id") { value(STRIKER_9001) }
        }
        put("periods/$recollect/exchanges", """{"students": [{"studentId": $SPECIAL_20002}]}""").andExpect {
            status { isOk() }
            jsonPath("$.points") { value(210) }
            jsonPath("$.pickups.length()") { value(2) }
            jsonPath("$.pickups[0].id") { value(SPECIAL_20001) }
            jsonPath("$.pickups[1].id") { value(SPECIAL_20002) }
        }
        // A 리콜렉트 candidate is no pickup of the usual period.
        put("periods/$main/exchanges", """{"students": [{"studentId": $SPECIAL_20001}]}""")
            .andExpect { problem(400, "invalidExchange") }
    }

    @Test
    fun `rows of the same times and pool share one period, a later run's included`() {
        assertEquals(
            0,
            run(
                true,
                oldRow(STRIKER_9001, "pickup", "https://example.com/notice/1"),
                oldRow(STRIKER_10001, "fes", "https://example.com/notice/1", "main"),
                oldRow(SPECIAL_20001, "recollect", "https://example.com/notice/2", "recollect"),
            ),
        )
        assertEquals(0, run(true, oldRow(SPECIAL_20002, "recollect", "https://example.com/notice/3", "recollect")))
        assertEquals(2, dsl.fetchCount(RECRUITMENT_PERIODS))
        assertEquals(periodOf(STRIKER_9001), periodOf(STRIKER_10001))
        assertEquals(periodOf(SPECIAL_20001), periodOf(SPECIAL_20002))
        // An unknown pool is a bad row: nothing loaded.
        val unknown = oldRow(STRIKER_9001, "encore", "https://example.com/4", "other")
        assertEquals(ImportResult.EXIT_FAILED, run(true, unknown))
        assertEquals(4, dsl.fetchCount(RECRUITMENT_BANNERS))
    }

    @Test
    fun `the pool follows the type, and a row whose pool disagrees with its type loads nothing`() {
        // No pool field: a 리콜렉트 row still gets its own period.
        assertEquals(
            0,
            run(
                true,
                oldRow(STRIKER_9001, "pickup", "https://example.com/notice/1"),
                oldRow(SPECIAL_20001, "recollect", "https://example.com/notice/2"),
            ),
        )
        val recollect = periodOf(SPECIAL_20001)
        assertEquals("recollect", dsl.fetchValue(RECRUITMENT_PERIODS.POOL, RECRUITMENT_PERIODS.ID.eq(recollect)))
        val mismatched =
            listOf(
                oldRow(SPECIAL_20002, "pickup", "https://example.com/notice/3", "encore"),
                oldRow(SPECIAL_20002, "recollect", "https://example.com/notice/3", "main"),
                oldRow(SPECIAL_20002, "encore", "https://example.com/notice/3", "recollect"),
            )
        for (bad in mismatched) assertEquals(ImportResult.EXIT_FAILED, run(true, bad))
        assertEquals(2, dsl.fetchCount(RECRUITMENT_BANNERS))
        assertEquals(2, dsl.fetchCount(RECRUITMENT_PERIODS))
    }

    @Test
    fun `the shipped banner file loads with one period per start and end, while it has no 리콜렉트 or 앙코르 rows`() {
        // Holds only while the file has no recollect, encore or pool rows: the first such rows add
        // periods of their own, and this count must change with them on purpose.
        val resource = DefaultResourceLoader().getResource(RecruitmentBannerImport.LOCATION)
        val bytes = resource.inputStream.use { it.readBytes() }
        val file = RecruitmentBannerImport.parse(bytes)
        // Placeholder rows for the file's students the test data does not have (no grade: the check passes).
        dsl.execute(
            """
            insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global,
              has_unique_item, created_at, updated_at)
            select id, 'manual', '학생' || id, 'striker', 'explosion', 'light', true, true, false, now(), now()
            from unnest(?::int[]) as id
            on conflict (id) do nothing
            """.trimIndent(),
            file.banners
                .flatMap { it.students }
                .distinct()
                .toTypedArray(),
        )
        assertEquals(0, import.run())
        assertEquals(file.banners.size, dsl.fetchCount(RECRUITMENT_BANNERS))
        assertEquals(
            file.banners.distinctBy { it.start.toInstant() to it.end.toInstant() }.size,
            dsl.fetchCount(RECRUITMENT_PERIODS),
        )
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
