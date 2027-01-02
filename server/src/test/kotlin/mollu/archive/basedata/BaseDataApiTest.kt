package mollu.archive.basedata

import mollu.archive.account.NamecardBackground
import mollu.archive.account.NamecardLineMode
import mollu.archive.account.PendingReason
import mollu.archive.account.Provider
import mollu.archive.account.TestAuthClock
import mollu.archive.account.TestAuthClockConfiguration
import mollu.archive.basedata.schaledb.EventStageArmor
import mollu.archive.basedata.schaledb.EventStageKind
import mollu.archive.coupon.CouponRewardItem
import mollu.archive.event.EnemySize
import mollu.archive.event.EventStageMark
import mollu.archive.event.RewardKind
import mollu.archive.event.StageRewardType
import mollu.archive.home.HomeOfferKind
import mollu.archive.inquiry.InquiryKind
import mollu.archive.inquiry.InquiryStatus
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.jooq.tables.references.RECRUITMENT_PERIODS
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.jooq.tables.references.SCHEDULE_OBSERVATIONS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.STUDENT_ALIASES
import mollu.archive.jooq.tables.references.STUDENT_KR_RELEASE_DATES
import mollu.archive.ranking.PickupGroup
import mollu.archive.ranking.PickupRunKind
import mollu.archive.ranking.PickupRunState
import mollu.archive.ranking.PickupVerdict
import mollu.archive.recruitment.AddNewStudents
import mollu.archive.recruitment.BannerType
import mollu.archive.recruitment.EventMatchRule
import mollu.archive.recruitment.ManualReason
import mollu.archive.recruitment.PitySource
import mollu.archive.recruitment.PityTag
import mollu.archive.recruitment.StackScope
import mollu.archive.recruitment.StudentKind
import mollu.archive.recruitment.WarningCode
import mollu.archive.report.ReportReason
import mollu.archive.schedule.CampaignArea
import mollu.archive.schedule.DungeonType
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.ForecastGroup
import mollu.archive.schedule.ForecastState
import mollu.archive.schedule.MainStoryHalf
import mollu.archive.schedule.NewObservation
import mollu.archive.schedule.PickupDetails
import mollu.archive.schedule.PickupRunType
import mollu.archive.schedule.RecollectMode
import mollu.archive.schedule.ScheduleJson
import mollu.archive.schedule.ScheduleKind
import mollu.archive.schedule.ScheduleObservations
import mollu.archive.schedule.ScheduleReason
import mollu.archive.schedule.ScheduleRegion
import mollu.archive.tactic.GradeMatch
import mollu.archive.tactic.MyTacticSort
import mollu.archive.tactic.TacticReason
import mollu.archive.tactic.TacticSort
import mollu.archive.tactic.Visibility
import mollu.archive.tactic.document.Slot
import org.jooq.JSON
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ObjectNode
import tools.jackson.module.kotlin.jacksonMapperBuilder
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import mollu.archive.account.Role as AccountRole

/**
 * Test 5 of plan step 3, section 7: the three list APIs (C4, C5) over the imported fixture data,
 * plus rows entered by hand (`origin = 'manual'`), which the lists include. Test 6 of step 4,
 * section 14: a student's `imageUrl` with the default local asset store.
 */
@AutoConfigureMockMvc
@Import(TestAuthClockConfiguration::class)
class BaseDataApiTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    @Autowired
    lateinit var clock: TestAuthClock

    @AfterEach
    fun resetClock() = clock.reset()

    @BeforeEach
    fun importFixtures() {
        runImport()
        val now = OffsetDateTime.now(ZoneOffset.UTC)
        // A manual student whose ID sorts before every imported one.
        dsl
            .insertInto(STUDENTS)
            .set(STUDENTS.ID, 90001)
            .set(STUDENTS.ORIGIN, Origin.MANUAL)
            .set(STUDENTS.NAME, "수동학생")
            .set(STUDENTS.ROLE, "special")
            .set(STUDENTS.ATTACK_TYPE, "sonic")
            .set(STUDENTS.DEFENSE_TYPE, "elastic")
            .set(STUDENTS.RELEASED_JP, true)
            .set(STUDENTS.RELEASED_GLOBAL, false)
            .set(STUDENTS.CREATED_AT, now)
            .set(STUDENTS.UPDATED_AT, now)
            .execute()
        // Manual bosses have no SchaleDB ID: they come after the imported ones, by key. "aaa" sorts
        // before every imported key, so a sort by key alone would put it first.
        listOf("zeta", "aaa", "echo").forEach { key ->
            dsl
                .insertInto(BOSSES)
                .set(BOSSES.KEY, key)
                .set(BOSSES.ORIGIN, Origin.MANUAL)
                .set(BOSSES.NAME, "수동보스$key")
                .set(BOSSES.SUPPORTS_TOTAL_ASSAULT, true)
                .set(BOSSES.SUPPORTS_GRAND_ASSAULT, false)
                .set(BOSSES.ARMOR_TYPE, "composite")
                .set(BOSSES.CREATED_AT, now)
                .set(BOSSES.UPDATED_AT, now)
                .execute()
        }
        // A manual season that starts with jp/total_assault/1; its larger id puts it first of the two.
        dsl
            .insertInto(SEASONS)
            .set(SEASONS.REGION, "jp")
            .set(SEASONS.CONTENT, "total_assault")
            .set(SEASONS.SEASON_DISPLAY, "M1")
            .set(SEASONS.BOSS_KEY, "alpha")
            .set(SEASONS.TERRAIN, "outdoor")
            .set(SEASONS.STARTS_AT, Instant.ofEpochSecond(1600000000).utc())
            .set(SEASONS.ENDS_AT, Instant.ofEpochSecond(1600500000).utc())
            .set(SEASONS.ORIGIN, Origin.MANUAL)
            .set(SEASONS.CREATED_AT, now)
            .set(SEASONS.UPDATED_AT, now)
            .execute()
        // Move alpha (801) behind charlie (803), so the SchaleDB ID order differs from the key order.
        dsl
            .update(BOSSES)
            .set(BOSSES.EXTERNAL_ID, 900)
            .where(BOSSES.KEY.eq("alpha"))
            .execute()

        // Rows marked missing from the source stay in every list.
        val missingSince = now.minusDays(1)
        dsl
            .update(STUDENTS)
            .set(STUDENTS.SOURCE_MISSING_SINCE, missingSince)
            .where(STUDENTS.ID.eq(MISSING_STUDENT))
            .execute()
        dsl
            .update(BOSSES)
            .set(BOSSES.SOURCE_MISSING_SINCE, missingSince)
            .where(BOSSES.KEY.eq(MISSING_BOSS))
            .execute()
        val marked =
            dsl
                .update(SEASONS)
                .set(SEASONS.SOURCE_MISSING_SINCE, missingSince)
                .where(SEASONS.REGION.eq("jp"), SEASONS.CONTENT.eq("grand_assault"), SEASONS.SEASON_DISPLAY.eq("2"))
                .execute()
        assertEquals(1, marked, "the season $MISSING_SEASON")

        // A merged season: global total assault 3 is the same as Japanese total assault 4 (display 2).
        // The import pairs by the rule (SeasonPairingTest); here the pair is set by hand. The import
        // itself pairs global total assault 2 (charlie, indoor) with Japanese display 3 in stage 2 (gap 1).
        dsl
            .update(SEASONS)
            .set(SEASONS.JP_SEASON_ID, seasonId("jp", "total_assault", 4))
            .where(SEASONS.ID.eq(seasonId("global", "total_assault", 3)))
            .execute()
    }

    // -----------------------------------------------------------------------------------------
    // Students
    // -----------------------------------------------------------------------------------------

    @Test
    fun `C4 and C5 - students come by id with codes, a name and an image URL only with an image key`() {
        // Step 4 (I5): the copy command writes image_key; the API adds mollu.assets.base-url,
        // which is /images/ with the default local store.
        val key = "students/icon/91001-0123456789ab.webp"
        dsl
            .update(STUDENTS)
            .set(STUDENTS.IMAGE_KEY, key)
            .where(STUDENTS.ID.eq(91001))
            .execute()

        // Plan step 8, test 6: a form number goes out as it is and is left out without one.
        dsl
            .update(STUDENTS)
            .set(STUDENTS.FORM_NO, 2.toShort())
            .where(STUDENTS.ID.eq(91002))
            .execute()

        // The party growth table: a unique item and the other form go out as they are.
        dsl
            .update(STUDENTS)
            .set(STUDENTS.HAS_UNIQUE_ITEM, true)
            .set(STUDENTS.LINKED_STUDENT_ID, 91004)
            .where(STUDENTS.ID.eq(91003))
            .execute()

        val students = getJson("/api/v1/students").get("students")
        val withForms = students.single { it.get("id").asInt() == 91003 }
        assertEquals(true, withForms.get("hasUniqueItem").booleanValue())
        assertEquals(91004, withForms.get("linkedStudentId").intValue())
        students.values().filter { it.get("id").asInt() != 91003 }.forEach {
            assertEquals(false, it.get("hasUniqueItem").booleanValue(), "no unique item: $it")
            assertTrue(it.has("linkedStudentId") && it.get("linkedStudentId").isNull, "null linkedStudentId: $it")
        }
        assertEquals(2, students.single { it.get("id").asInt() == 91002 }.get("formNo").intValue())
        students.values().filter { it.get("id").asInt() != 91002 }.forEach {
            assertTrue(it.has("formNo") && it.get("formNo").isNull, "null formNo: $it")
        }

        assertEquals(listOf(90001) + (91001..91020).toList(), students.values().map { it.get("id").asInt() })
        assertTrue(students.values().any { it.get("id").asInt() == MISSING_STUDENT }, "a missing student stays")
        val first = students.single { it.get("id").asInt() == 91001 }
        assertEquals("테스트학생01(보정)", first.get("name").stringValue(), "the effective (corrected) name")
        assertEquals("striker", first.get("role").stringValue())
        assertEquals("explosion", first.get("attackType").stringValue())
        assertEquals("light", first.get("defenseType").stringValue())
        assertEquals("dealer", first.get("tacticRole").stringValue())
        assertEquals(true, first.get("releasedJp").asBoolean())
        assertEquals(true, first.get("releasedGlobal").asBoolean())

        val special = students.single { it.get("id").asInt() == 91009 }
        assertEquals("special", special.get("role").stringValue())
        assertEquals("composite", students.single { it.get("id").asInt() == 91006 }.get("defenseType").stringValue())
        val jpOnly = students.single { it.get("id").asInt() == 91018 }
        assertEquals(
            listOf(true, false),
            listOf(jpOnly.get("releasedJp").asBoolean(), jpOnly.get("releasedGlobal").asBoolean()),
        )

        assertEquals("/images/$key", first.get("imageUrl").stringValue())
        // C5: every other student has no image key, so imageUrl is null and the name is shown instead.
        students.values().filter { it.get("id").asInt() != 91001 }.forEach {
            assertTrue(it.has("imageUrl") && it.get("imageUrl").isNull, "imageUrl is null: $it")
        }
        students.values().forEach {
            assertTrue(it.get("name").stringValue().isNotBlank())
            assertTrue(!it.has("imageSourceUrl"), "imageSourceUrl is not exposed")
            assertTrue(!it.has("imageKey") && !it.has("imageCopiedFrom"), "the key columns are not exposed")
        }
        val manual = students.first()
        assertEquals("수동학생", manual.get("name").stringValue())
        assertTrue(manual.get("tacticRole").isNull)
    }

    /**
     * 내 학생's filters and sorts (my students plan 3): the position as stored, and 출시일 as the KST
     * date of the earliest banner that has the student as a pickup, the second pickup too; with no
     * banner, none, and the list says whether any student has one.
     */
    @Test
    fun `students carry the position and the date of their first pickup banner`() {
        dsl.execute("truncate recruitment_periods restart identity cascade")
        dsl
            .update(STUDENTS)
            .set(STUDENTS.POSITION, "back")
            .where(STUDENTS.ID.eq(91001))
            .execute()
        val before = getJson("/api/v1/students")
        assertEquals(false, before.get("anyReleasedOn").booleanValue())
        assertTrue(before.get("students").values().all { it.has("releasedOn") && it.get("releasedOn").isNull })

        // 16:00 UTC is 01:00 KST the next day.
        val early = recruitmentPeriod("2025-12-31T16:00:00Z")
        val late = recruitmentPeriod("2026-11-18T02:00:00Z")
        recruitmentBanner(late, 91001, null)
        recruitmentBanner(early, 91002, 91001)
        recruitmentBanner(late, 91002, null)
        // A banner that has not started is no release yet.
        recruitmentBanner(recruitmentPeriod("2099-01-01T02:00:00Z"), 91003, null)

        val after = getJson("/api/v1/students")
        assertEquals(true, after.get("anyReleasedOn").booleanValue())
        val students = after.get("students").values().associateBy { it.get("id").asInt() }
        assertEquals("back", students.getValue(91001).get("position").stringValue())
        assertTrue(students.getValue(91002).get("position").isNull)
        assertEquals("2026-01-01", students.getValue(91001).get("releasedOn").stringValue())
        assertEquals("2026-01-01", students.getValue(91002).get("releasedOn").stringValue())
        assertTrue(students.getValue(91003).get("releasedOn").isNull)
    }

    /**
     * 학생부 최신순 (direction.md 68.1): a 예정 student carries the KST day of its first run in Japan,
     * the earliest Japanese first pickup of the record or the Japan entries, or the first run of the
     * event that gives it away; reruns do not count, and a student out in Korea carries none.
     */
    @Test
    fun `upcoming students carry the day of their first run in Japan`() {
        dsl.deleteFrom(SCHEDULE_OBSERVATIONS).execute()
        dsl.deleteFrom(SCHEDULE_ENTRIES).execute()
        dsl
            .update(STUDENTS)
            .set(STUDENTS.RELEASED_GLOBAL, false)
            .where(STUDENTS.ID.`in`(91002, 91003, 91004, 91005, 91018))
            .execute()
        dsl
            .update(STUDENTS)
            .set(STUDENTS.WELFARE_EVENT_ID, 99901)
            .where(STUDENTS.ID.eq(91004))
            .execute()

        // 16:00 UTC is 01:00 KST the next day.
        pickup(Region.JP, "2026-10-27T16:00:00Z", PickupRunType.FIRST, 91001, 91002, 91003)
        pickup(Region.JP, "2026-12-01T02:00:00Z", PickupRunType.FIRST, 91002)
        pickup(Region.JP, "2026-01-01T02:00:00Z", PickupRunType.RERUN, 91018)
        // A rerun alone gives no day.
        pickup(Region.JP, "2026-02-01T02:00:00Z", PickupRunType.RERUN, 91005)
        // Korean and Global rows do not count.
        pickupEntry("kr", "2026-03-01T02:00:00Z", 91005)
        pickup(Region.GLOBAL, "2026-04-01T02:00:00Z", PickupRunType.FIRST, 91005)
        pickupEntry("jp", "2026-11-25T02:00:00Z", 91018)
        val at = OffsetDateTime.parse("2026-11-01T00:00:00Z")
        for ((runType, start) in listOf("first" to "2026-09-23T02:00:00Z", "rerun" to "2026-08-01T02:00:00Z")) {
            dsl
                .insertInto(GAME_EVENTS)
                .set(GAME_EVENTS.EVENT_ID, 99901)
                .set(GAME_EVENTS.RUN_TYPE, runType)
                .set(GAME_EVENTS.JP_STARTS_AT, OffsetDateTime.parse(start))
                .set(GAME_EVENTS.JP_ENDS_AT, OffsetDateTime.parse(start).plusDays(14))
                .set(GAME_EVENTS.CREATED_AT, at)
                .set(GAME_EVENTS.UPDATED_AT, at)
                .execute()
        }

        val students =
            getJson("/api/v1/students").get("students").values().associate {
                val day = it.get("jpReleasedOn")
                it.get("id").asInt() to if (day.isNull) null else day.stringValue()
            }
        assertEquals(null, students.getValue(91001), "out in Korea")
        assertEquals("2026-10-28", students.getValue(91002))
        assertEquals("2026-10-28", students.getValue(91003))
        assertEquals("2026-09-23", students.getValue(91004))
        assertEquals("2026-11-25", students.getValue(91018))
        assertEquals(null, students.getValue(91005), "a Japanese rerun, a Korean entry and a Global record only")
    }

    private fun pickupEntry(
        region: String,
        start: String,
        student: Int,
    ) {
        val at = OffsetDateTime.parse("2026-11-01T00:00:00Z")
        dsl
            .insertInto(SCHEDULE_ENTRIES)
            .set(SCHEDULE_ENTRIES.SOURCE_URL, "https://example.com/$region/$student")
            .set(SCHEDULE_ENTRIES.NOTICE_DATE, LocalDate.parse("2026-01-01"))
            .set(SCHEDULE_ENTRIES.REGION, region)
            .set(SCHEDULE_ENTRIES.KIND, ScheduleKind.PICKUP.code)
            .set(SCHEDULE_ENTRIES.STARTS_AT, OffsetDateTime.parse(start))
            .set(SCHEDULE_ENTRIES.AFTER_MAINTENANCE, false)
            .set(
                SCHEDULE_ENTRIES.DETAILS,
                JSON.valueOf(ScheduleJson.write(PickupDetails(listOf(student), PickupRunType.FIRST))),
            ).set(SCHEDULE_ENTRIES.CREATED_AT, at)
            .execute()
    }

    private fun pickup(
        region: Region,
        start: String,
        runType: PickupRunType,
        vararg students: Int,
    ) {
        val startsAt = OffsetDateTime.parse(start)
        ScheduleObservations(dsl).insertIfAbsent(
            NewObservation(
                region,
                students.joinToString("-"),
                startsAt,
                startsAt.plusDays(14),
                PickupDetails(students.toList(), runType),
            ),
            startsAt,
        )
    }

    /**
     * 내 학생's card shows the upper-body picture as the home and 미래시 do (direction.md 67.2): a
     * `collectionUrl` only with a collection key, none once the collection prefix is taken down.
     */
    @Test
    fun `students carry the upper-body picture URL only with a key that is not taken down`() {
        val key = "students/collection/91001-0123456789ab.webp"
        dsl
            .update(STUDENTS)
            .set(STUDENTS.COLLECTION_KEY, key)
            .where(STUDENTS.ID.eq(91001))
            .execute()

        fun collections() =
            getJson("/api/v1/students").get("students").values().associate {
                it.get("id").asInt() to it.get("collectionUrl")
            }

        val shown = collections()
        assertEquals("/images/$key", shown.getValue(91001).stringValue())
        shown.filterKeys { it != 91001 }.forEach { (id, url) -> assertTrue(url.isNull, "null collectionUrl: $id") }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'students/collection/', 'test', now())",
        )
        assertTrue(collections().values.all { it.isNull }, "no upper-body picture once taken down")
    }

    // -----------------------------------------------------------------------------------------
    // One student (Step 12 plan 3.1)
    // -----------------------------------------------------------------------------------------

    @Test
    fun `one student carries every field of its list item`() {
        dsl
            .update(STUDENTS)
            .set(STUDENTS.COLLECTION_KEY, "students/collection/91003-0123456789ab.webp")
            .set(STUDENTS.POSITION, "front")
            .set(STUDENTS.STAR_GRADE, 2.toShort())
            .where(STUDENTS.ID.eq(91003))
            .execute()
        val list = getJson("/api/v1/students").get("students").values().associateBy { it.get("id").asInt() }

        for (id in listOf(90001, 91001, 91002, 91003)) {
            val one = getJson("/api/v1/students/$id") as ObjectNode
            assertTrue(DETAIL_ONLY.all(one::has), "the detail fields: $one")
            assertEquals(list.getValue(id), one.deepCopy().apply { remove(DETAIL_ONLY) })
        }
    }

    @Test
    fun `one student carries the full-body picture URL only with a key that is not taken down`() {
        val key = "students/portrait/91001-0123456789ab.webp"
        dsl
            .update(STUDENTS)
            .set(STUDENTS.PORTRAIT_KEY, key)
            .set(STUDENTS.COLLECTION_KEY, "students/collection/91001-0123456789ab.webp")
            .where(STUDENTS.ID.`in`(91001, 91002))
            .execute()
        dsl
            .update(STUDENTS)
            .setNull(STUDENTS.PORTRAIT_KEY)
            .where(STUDENTS.ID.eq(91002))
            .execute()

        fun pictures(id: Int) = getJson("/api/v1/students/$id").let { it.get("collectionUrl") to it.get("portraitUrl") }

        assertEquals("/images/$key", pictures(91001).second.stringValue())
        assertTrue(pictures(91002).second.isNull, "no portrait key, no portraitUrl")

        takeDown("students/portrait/")
        assertTrue(pictures(91001).second.isNull, "no full-body picture once taken down")
        assertTrue(!pictures(91001).first.isNull, "the upper-body picture stays")

        takeDown("students/")
        assertEquals(true to true, pictures(91001).let { it.first.isNull to it.second.isNull })
    }

    @Test
    fun `one student carries the full-body picture's box only with its URL`() {
        dsl
            .update(STUDENTS)
            .set(STUDENTS.PORTRAIT_KEY, "students/portrait/91001-0123456789ab.webp")
            .set(STUDENTS.PORTRAIT_BOX, arrayOf<Short?>(12, 3, 240, 610, 130))
            .where(STUDENTS.ID.eq(91001))
            .execute()
        dsl
            .update(STUDENTS)
            .set(STUDENTS.PORTRAIT_KEY, "students/portrait/91003-0123456789ab.webp")
            .where(STUDENTS.ID.eq(91003))
            .execute()

        fun box(id: Int) = getJson("/api/v1/students/$id").get("portraitBox")

        assertEquals(
            mapOf("x" to 12, "y" to 3, "w" to 240, "h" to 610, "centerX" to 130),
            box(91001).properties().associate { it.key to it.value.asInt() },
        )
        assertTrue(box(91002).isNull, "no key, no box")
        assertTrue(box(91003).isNull, "a key without a box")

        takeDown("students/portrait/")
        assertTrue(box(91001).isNull, "no box once the picture is taken down")
    }

    @Test
    fun `one student carries its short aliases, file then rule then schaledb, each in Korean order`() {
        dsl.deleteFrom(STUDENT_ALIASES).execute()
        listOf(
            Triple(91003, "운유카", "schaledb"),
            Triple(91003, "체유카", "schaledb"),
            Triple(91003, "테르밋 화이트", "schaledb"),
            Triple(91003, "운우카", "rule"),
            Triple(91003, "가우카", "rule"),
            Triple(91003, "하유카", "file"),
            Triple(91003, "나유카", "file"),
            Triple(91004, "다른폼", "rule"),
        ).forEach { (id, alias, source) -> alias(id, alias, source, enabled = true) }
        alias(91003, "꺼진별명", "file", enabled = false)

        fun short(id: Int) = getJson("/api/v1/students/$id").get("shortAliases").values().map { it.stringValue() }

        assertEquals(listOf("나유카", "하유카", "가우카", "운우카", "운유카", "체유카"), short(91003))
        assertEquals(listOf("다른폼"), short(91004), "each form has its own aliases")
        assertEquals(emptyList(), short(91001))
        // The list keeps every enabled alias, the spaced one too.
        assertTrue(
            getJson("/api/v1/students/91003").get("aliases").values().any { it.stringValue() == "테르밋 화이트" },
        )
    }

    @Test
    fun `an unknown student is a 404 studentNotFound problem`() {
        mockMvc.get("/api/v1/students/99999").andExpect {
            status { isNotFound() }
            content { contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON) }
            jsonPath("$.status") { value(404) }
            jsonPath("$.code") { value("studentNotFound") }
        }
    }

    private fun takeDown(scope: String) {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', ?, 'test', now())",
            scope,
        )
    }

    private fun alias(
        id: Int,
        alias: String,
        source: String,
        enabled: Boolean,
    ) {
        dsl
            .insertInto(STUDENT_ALIASES)
            .set(STUDENT_ALIASES.STUDENT_ID, id)
            .set(STUDENT_ALIASES.ALIAS, alias)
            .set(STUDENT_ALIASES.SOURCE, source)
            .set(STUDENT_ALIASES.ENABLED, enabled)
            .execute()
    }

    /** 내 모집 기록's ★3 picker lists the students whose initial grade is ★3 (spec 6.2 `star_grade`). */
    @Test
    fun `students carry their initial star grade, none until the import has it`() {
        dsl
            .update(STUDENTS)
            .set(STUDENTS.STAR_GRADE, 3.toShort())
            .where(STUDENTS.ID.eq(91001))
            .execute()
        dsl
            .update(STUDENTS)
            .setNull(STUDENTS.STAR_GRADE)
            .where(STUDENTS.ID.eq(91002))
            .execute()

        val students = getJson("/api/v1/students").get("students").values().associateBy { it.get("id").asInt() }
        assertEquals(3, students.getValue(91001).get("starGrade").asInt())
        assertTrue(students.getValue(91002).get("starGrade").isNull)
    }

    @Test
    fun `a pickup banner gives the release date from its start on`() {
        dsl.execute("truncate recruitment_periods restart identity cascade")
        val start = Instant.parse("2099-01-01T02:00:00Z")
        recruitmentBanner(recruitmentPeriod(start.toString()), 91003, null)

        fun releasedOn(at: Instant): Pair<Boolean, String?> {
            clock.offset = Duration.ZERO
            clock.offset = Duration.between(clock.now(), at)
            val body = getJson("/api/v1/students")
            val student = body.get("students").values().single { it.get("id").asInt() == 91003 }
            return body.get("anyReleasedOn").booleanValue() to
                student.get("releasedOn").takeUnless(JsonNode::isNull)?.stringValue()
        }
        clock.freeze()
        assertEquals(false to null, releasedOn(start.minusSeconds(1)))
        assertEquals(true to "2099-01-01", releasedOn(start))
    }

    /** A stored Korean release date wins over the first pickup, else the first pickup, else none (spec 8). */
    @Test
    fun `a stored Korean release date wins over the first pickup banner`() {
        dsl.execute("truncate recruitment_periods restart identity cascade")
        val early = recruitmentPeriod("2026-01-01T02:00:00Z")
        val late = recruitmentPeriod("2026-11-18T02:00:00Z")
        recruitmentBanner(early, 91001, null)
        recruitmentBanner(late, 91002, null)
        recruitmentBanner(early, 91004, null)
        // Later than 91001's pickup, earlier than 91002's; 91003 has no pickup; 91004 has no row.
        krReleaseDate(91001, "2026-06-01")
        krReleaseDate(91002, "2025-03-01")
        krReleaseDate(91003, "2024-05-05")

        val body = getJson("/api/v1/students")
        assertEquals(true, body.get("anyReleasedOn").booleanValue())
        val students = body.get("students").values().associateBy { it.get("id").asInt() }
        assertEquals("2026-06-01", students.getValue(91001).get("releasedOn").stringValue())
        assertEquals("2025-03-01", students.getValue(91002).get("releasedOn").stringValue())
        assertEquals("2024-05-05", students.getValue(91003).get("releasedOn").stringValue())
        assertEquals("2026-01-01", students.getValue(91004).get("releasedOn").stringValue())
        // The detail carries the same item, unwrapped.
        assertEquals("2025-03-01", getJson("/api/v1/students/91002").get("releasedOn").stringValue())
    }

    @Test
    fun `stored Korean release dates alone make anyReleasedOn true`() {
        dsl.execute("truncate recruitment_periods restart identity cascade")
        krReleaseDate(91003, "2024-05-05")

        val body = getJson("/api/v1/students")
        assertEquals(true, body.get("anyReleasedOn").booleanValue())
    }

    private fun krReleaseDate(
        student: Int,
        day: String,
    ) {
        dsl
            .insertInto(STUDENT_KR_RELEASE_DATES)
            .set(STUDENT_KR_RELEASE_DATES.STUDENT_ID, student)
            .set(STUDENT_KR_RELEASE_DATES.RELEASED_ON, LocalDate.parse(day))
            .set(STUDENT_KR_RELEASE_DATES.SOURCE_URL, "https://example.com/notice/$student")
            .execute()
    }

    private fun recruitmentPeriod(start: String): Long {
        val startsAt = OffsetDateTime.parse(start)
        return dsl
            .insertInto(RECRUITMENT_PERIODS)
            .set(RECRUITMENT_PERIODS.STARTS_AT, startsAt)
            .set(RECRUITMENT_PERIODS.ENDS_AT, startsAt.plusDays(14))
            .returningResult(RECRUITMENT_PERIODS.ID)
            .fetchSingle()
            .value1()!!
    }

    private fun recruitmentBanner(
        period: Long,
        pickup: Int,
        second: Int?,
    ) {
        val at = OffsetDateTime.parse("2026-11-01T00:00:00Z")
        dsl
            .insertInto(RECRUITMENT_BANNERS)
            .set(RECRUITMENT_BANNERS.PERIOD_ID, period)
            .set(RECRUITMENT_BANNERS.TYPE, "pickup")
            .set(RECRUITMENT_BANNERS.RERUN, false)
            .set(RECRUITMENT_BANNERS.PICKUP_STUDENT_ID, pickup)
            .set(RECRUITMENT_BANNERS.SECOND_PICKUP_STUDENT_ID, second)
            .set(RECRUITMENT_BANNERS.STACK_SCOPE, "regular")
            .set(RECRUITMENT_BANNERS.SOURCE_URL, "https://example.com/notice/$period/$pickup")
            .set(RECRUITMENT_BANNERS.CREATED_AT, at)
            .set(RECRUITMENT_BANNERS.UPDATED_AT, at)
            .execute()
    }

    // -----------------------------------------------------------------------------------------
    // Bosses
    // -----------------------------------------------------------------------------------------

    @Test
    fun `C4 - bosses come by SchaleDB id, manual bosses last by key, terrains in a fixed order`() {
        val bosses = getJson("/api/v1/bosses").get("bosses").values().associateBy { it.get("key").stringValue() }

        // bravo 802, charlie 803, alpha 900 (moved in the setup), then the manual ones by key.
        assertEquals(listOf("bravo", "charlie", "alpha", "aaa", "echo", "zeta"), bosses.keys.toList())
        assertTrue(MISSING_BOSS in bosses, "a missing boss stays")
        val alpha = bosses.getValue("alpha")
        assertEquals("테스트보스알파", alpha.get("name").stringValue())
        assertEquals("heavy", alpha.get("armorType").stringValue())
        assertTrue(alpha.get("subArmorType").isNull, "emptied by a JSON null correction")
        assertEquals(listOf("street", "outdoor"), alpha.get("terrains").values().map { it.stringValue() })
        assertEquals("lunatic", alpha.get("maxDifficultyJp").stringValue())
        assertEquals("lunatic", alpha.get("maxDifficultyGlobal").stringValue())
        assertEquals(true, alpha.get("supportsTotalAssault").asBoolean())
        assertEquals(true, alpha.get("supportsGrandAssault").asBoolean())
        assertEquals("explosion", alpha.get("attackType").stringValue())
        assertEquals("pierce", alpha.get("attackTypeInsane").stringValue())
        assertEquals(
            listOf(180, 180, 180, 180, 240, 240, 270, 270),
            alpha.get("battleSeconds").values().map { it.asInt() },
        )

        val bravo = bosses.getValue("bravo")
        assertEquals(0, bravo.get("battleSeconds").size(), "no BattleDuration is an empty list")
        // No skill name, skill text or profile (spec 11.1; design standard 88.5).
        val raw = getJson("/api/v1/bosses").toString()
        listOf("가짜 스킬", "가짜 설명", "가짜 보스 소개").forEach { assertTrue(it !in raw, it) }
        assertEquals("elastic", bravo.get("armorType").stringValue())
        assertEquals("torment", bravo.get("maxDifficultyJp").stringValue())
        assertTrue(bravo.get("maxDifficultyGlobal").isNull, "not released in global")

        val charlie = bosses.getValue("charlie")
        assertEquals(listOf("street", "indoor"), charlie.get("terrains").values().map { it.stringValue() })
        assertEquals(false, charlie.get("supportsGrandAssault").asBoolean())

        val echo = bosses.getValue("echo")
        assertEquals("composite", echo.get("armorType").stringValue())
        assertEquals(0, echo.get("terrains").size())
        assertTrue(echo.get("maxDifficultyJp").isNull)
    }

    @Test
    fun `a boss carries each difficulty's stats of its Boss rank enemies, empty without rows`() {
        // Made-up rows. bravo is raid 802: two bosses and a summon on Normal, one boss on Lunatic.
        dsl.execute("delete from enemy_stats")
        dsl.execute("delete from raid_enemies")
        dsl.execute(
            """
            insert into enemy_stats values
              (11, 'Boss', null, 100, 200, 10, 20, 1, 2),
              (12, 'Boss', null, 300, 300, 30, 30, 3, 3),
              (13, 'Summoned', null, 5, 5, 5, 5, 5, 5),
              (18, 'Boss', null, 4000000000, 4000000000, 70, 70, 7, 7)
            """.trimIndent(),
        )
        // Enemy 19 has no stats row.
        dsl.execute(
            "insert into raid_enemies values (802, 0, 0, 12), (802, 0, 1, 13), (802, 0, 2, 11), " +
                "(802, 7, 0, 19), (802, 7, 1, 18)",
        )

        val bosses = getJson("/api/v1/bosses").get("bosses").values().associateBy { it.get("key").stringValue() }

        // Enemy 11 grows: at level 17, 100 + 100 * 16 / 99 = 116.16, rounded up.
        val expected =
            """
            [{"difficulty": "normal", "level": 17, "enemies": [
               {"name": null, "terrain": null, "hp": 300, "attack": 30, "defense": 3, "hpBars": null, "details": null},
               {"name": null, "terrain": null, "hp": 117, "attack": 12, "defense": 2, "hpBars": null, "details": null}]},
             {"difficulty": "lunatic", "level": 90, "enemies": [
               {"name": null, "terrain": null, "hp": 4000000000, "attack": 70, "defense": 7,
                "hpBars": {"count": 20000, "source": "computed"}, "details": null}]}]
            """.trimIndent()
        assertEquals(jacksonMapperBuilder().build().readTree(expected), bosses.getValue("bravo").get("stats"))
        assertEquals(0, bosses.getValue("charlie").get("stats").size(), "a raid with no rows")
        assertEquals(0, bosses.getValue("aaa").get("stats").size(), "a manual boss has no raid")
    }

    @Test
    fun `a boss enemy carries its other stats at the level, and its terrain where stored`() {
        // Made-up rows: enemy 21 has every other stat (V81), 22 is a row from before V81.
        dsl.execute("delete from enemy_stats")
        dsl.execute("delete from raid_enemies")
        dsl.execute(
            """
            insert into enemy_stats values
              (21, 'Boss', null, 100, 100, 10, 10, 1, 1, '가짜 적 이름', 100, 199, 0, 99,
               5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17)
            """.trimIndent(),
        )
        dsl.execute("insert into enemy_stats values (22, 'Boss', null, 300, 300, 30, 30, 3, 3)")
        dsl.execute("insert into raid_enemies values (802, 5, 0, 21, 'indoor'), (802, 5, 1, 22, 'outdoor')")

        val bosses = getJson("/api/v1/bosses").get("bosses").values().associateBy { it.get("key").stringValue() }

        // Alternatives by terrain: their names are not shown (spec 11.1).
        // INSANE is level 80: 100 + 99 * 79 / 99 = 179, and 0 + 99 * 79 / 99 = 79.
        val expected =
            """
            [{"difficulty": "insane", "level": 80, "enemies": [
               {"name": null, "terrain": "indoor", "hp": 100, "attack": 10, "defense": 1, "hpBars": null, "details": {
                 "healPower": 179, "defensePenetration": 79, "accuracy": 5, "dodge": 6, "critical": 7,
                 "criticalResist": 8, "criticalDamageRate": 9, "criticalDamageResistRate": 10, "stability": 11,
                 "range": 12, "damagedRatio": 13, "oppressionPower": 14, "oppressionResist": 15,
                 "groggyGauge": 16, "groggyTime": 17}},
               {"name": null, "terrain": "outdoor", "hp": 300, "attack": 30, "defense": 3, "hpBars": null, "details": null}]}]
            """.trimIndent()
        assertEquals(jacksonMapperBuilder().build().readTree(expected), bosses.getValue("bravo").get("stats"))
    }

    @Test
    fun `HP bars are typed or worked out on TORMENT and LUNATIC, and names show where a boss has several`() {
        // Made-up rows. bravo (802): two enemies on LUNATIC, one on TORMENT and HARD; charlie (803): one.
        dsl.execute("delete from enemy_stats")
        dsl.execute("delete from raid_enemies")
        dsl.execute(
            """
            insert into enemy_stats (enemy_id, rank, hp_lv1, hp_lv100, attack_lv1, attack_lv100, defense_lv1,
              defense_lv100, name) values
              (31, 'Boss', 400000, 400000, 1, 1, 1, 1, '가짜 적 갑'),
              (32, 'Boss', 300000, 300000, 1, 1, 1, 1, '가짜 적 을'),
              (33, 'Boss', 600000, 600000, 1, 1, 1, 1, '가짜 적 병'),
              (34, 'Boss', 400000, 400000, 1, 1, 1, 1, '가짜 적 정')
            """.trimIndent(),
        )
        dsl.execute(
            "insert into raid_enemies (raid_id, difficulty, position, enemy_id) values " +
                "(802, 1, 0, 31), (802, 6, 0, 33), (802, 7, 0, 31), (802, 7, 1, 32), (803, 7, 0, 34), " +
                "(803, 6, 0, 99), (803, 6, 1, 34)",
        )
        // A typed count for bravo LUNATIC's second enemy, whose HP does not divide by 200,000.
        dsl.execute("insert into boss_hp_bars values ('bravo', 7, 1, 5, 'a made-up video')")
        // charlie TORMENT lists enemy 99, which has no stats: enemy 34 moves to index 0, and index 0's
        // typed count is not its own, so none is used there.
        dsl.execute("insert into boss_hp_bars values ('charlie', 6, 0, 9, 'a made-up video')")

        fun enemies(key: String) =
            getJson("/api/v1/bosses")
                .get("bosses")
                .values()
                .first { it.get("key").stringValue() == key }
                .get("stats")
                .values()
                .associate { stats ->
                    stats.get("difficulty").stringValue() to
                        stats.get("enemies").values().map { "${it.get("name")} ${it.get("hpBars")}" }
                }

        assertEquals(
            mapOf(
                "hard" to listOf(""""가짜 적 갑" null"""),
                "torment" to listOf(""""가짜 적 병" {"count":3,"source":"computed"}"""),
                "lunatic" to
                    listOf(
                        """"가짜 적 갑" {"count":2,"source":"computed"}""",
                        """"가짜 적 을" {"count":5,"source":"typed"}""",
                    ),
            ),
            enemies("bravo"),
        )
        assertEquals(
            mapOf(
                "torment" to listOf("""null {"count":2,"source":"computed"}"""),
                "lunatic" to listOf("""null {"count":2,"source":"computed"}"""),
            ),
            enemies("charlie"),
            "one enemy: no name",
        )

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('game_text_hidden', 'enemy_names', 'test', now())",
        )
        assertTrue(enemies("bravo").values.flatten().all { it.startsWith("null ") }, "taken down: no names at once")
    }

    @Test
    fun `HP bars are HP over 200,000 on TORMENT and LUNATIC, and a typed count wins`() {
        // 예소드 TORMENT, 시로&쿠로 TORMENT, KAITEN TORMENT and LUNATIC (boss info plan 5).
        listOf(180L, 45L, 175L, 225L, 150L).forEach {
            assertEquals(BossHpBars(it, HpBarSource.COMPUTED), bossHpBars(null, Difficulty.TORMENT, it * 200_000))
        }
        assertEquals(BossHpBars(600, HpBarSource.COMPUTED), bossHpBars(null, Difficulty.LUNATIC, 120_000_000))
        assertEquals(BossHpBars(7, HpBarSource.TYPED), bossHpBars(7, Difficulty.TORMENT, 400_000))
        assertNull(bossHpBars(null, Difficulty.INSANE, 400_000), "below TORMENT")
    }

    @Test
    fun `a boss has a banner URL only with a banner key that is not taken down`() {
        // Step 11e: the fill writes banner_key; the API adds the base URL like a student's imageUrl.
        dsl.execute("update bosses set banner_key = 'bosses/banner/' || key || '-0123456789ab.png'")
        dsl.execute("update bosses set banner_key = null where key = 'charlie'")
        dsl.execute("update bosses set banner_taken_down = true where key = 'bravo'")

        fun banners() =
            getJson("/api/v1/bosses").get("bosses").values().associate {
                it.get("key").stringValue() to it.get("bannerUrl").takeUnless { url -> url.isNull }?.stringValue()
            }

        val banners = banners()
        assertEquals("/images/bosses/banner/alpha-0123456789ab.png", banners["alpha"])
        assertEquals(null, banners["bravo"], "taken down")
        assertEquals(null, banners["charlie"], "no key")
        assertTrue(
            getJson("/api/v1/bosses").get("bosses").values().all { it.has("bannerUrl") },
            "every boss carries the field",
        )

        // A takedown flag on bosses/ covers bosses/banner/: no boss has an address.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'bosses/', 'test', now())",
        )
        assertTrue(banners().values.all { it == null }, banners().toString())
    }

    @Test
    fun `a boss carries the read screen's pictures for the editor's preview`() {
        dsl.execute(
            """
            update bosses set banner_key = 'bosses/banner/alpha-0123456789ab.png',
              banner_face_x = 30, banner_face_y = 40, banner_scale = 0.8,
              insane_key = 'bosses/banner-insane/alpha-0123456789ab.png', insane_face_x = 60, insane_face_y = 20,
              insane_scale = null
            where key = 'alpha'
            """.trimIndent(),
        )
        dsl.execute(
            "update bosses set insane_key = 'bosses/banner-insane/bravo-0123456789ab.png', insane_taken_down = true, " +
                "insane_face_x = null, insane_face_y = null, insane_scale = null where key = 'bravo'",
        )
        dsl.execute(
            """
            insert into boss_lobby_backgrounds (boss_key, terrain, storage_key, taken_down) values
              ('alpha', 'street', 'bosses/lobby-bg/alpha/street-0123456789ab.png', false),
              ('alpha', 'indoor', 'bosses/lobby-bg/alpha/indoor-0123456789ab.png', true),
              ('alpha', 'outdoor', null, false)
            """.trimIndent(),
        )

        fun bosses() = getJson("/api/v1/bosses").get("bosses").values().associateBy { it.get("key").stringValue() }

        fun face(node: JsonNode) = listOf(node.get("x").asInt(), node.get("y").asInt(), node.get("scale").asDouble())

        val alpha = bosses().getValue("alpha")
        assertEquals("/images/bosses/banner-insane/alpha-0123456789ab.png", alpha.get("insaneUrl").stringValue())
        assertEquals(listOf(60, 20, 1.0), face(alpha.get("insaneFace")), "no scale is 1")
        assertEquals(listOf(30, 40, 0.8), face(alpha.get("bannerFace")))
        assertEquals(
            listOf("street" to "/images/bosses/lobby-bg/alpha/street-0123456789ab.png"),
            alpha
                .get(
                    "lobbyBackgrounds",
                ).values()
                .map { it.get("terrain").stringValue() to it.get("url").stringValue() },
            "the taken-down and the unfilled rows are not sent",
        )
        val bravo = bosses().getValue("bravo")
        assertTrue(bravo.get("insaneUrl").isNull, "taken down")
        assertEquals(listOf(50, 50, 1.0), face(bravo.get("insaneFace")))
        assertEquals(0, bravo.get("lobbyBackgrounds").size())

        // A flag on bosses/lobby-bg/ hides the lobby backgrounds alone.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'bosses/lobby-bg/', 'test', now())",
        )
        val noLobby = bosses().getValue("alpha")
        assertEquals(0, noLobby.get("lobbyBackgrounds").size())
        assertTrue(noLobby.get("insaneUrl").isString, "the Insane illustration stays")

        // A takedown flag on bosses/ covers every boss picture.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'bosses/', 'test', now())",
        )
        val hidden = bosses().getValue("alpha")
        assertTrue(hidden.get("insaneUrl").isNull)
        assertEquals(0, hidden.get("lobbyBackgrounds").size())
    }

    @Test
    fun `a boss carries its tall picture, null when missing or taken down`() {
        dsl.execute(
            """
            insert into raid_pictures (kind, name, storage_key, taken_down, created_at, updated_at) values
              ('boss-portrait', 'alpha', 'bosses/portrait/alpha-0123456789ab.webp', false, now(), now()),
              ('boss-portrait', 'bravo', 'bosses/portrait/bravo-0123456789ab.webp', true, now(), now()),
              ('boss-portrait', 'charlie', null, false, now(), now())
            """.trimIndent(),
        )

        fun portraits() =
            getJson("/api/v1/bosses").get("bosses").values().associate {
                val url = it.get("portraitUrl")
                it.get("key").stringValue() to (if (url.isNull) null else url.stringValue())
            }

        val shown = portraits()
        assertEquals("/images/bosses/portrait/alpha-0123456789ab.webp", shown["alpha"])
        assertEquals(null, shown["bravo"], "taken down")
        assertEquals(null, shown["charlie"], "not filled")

        // A flag on bosses/portrait/ hides them all.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'bosses/portrait/', 'test', now())",
        )
        assertTrue(portraits().values.all { it == null }, portraits().toString())
    }

    // -----------------------------------------------------------------------------------------
    // Seasons
    // -----------------------------------------------------------------------------------------

    @Test
    fun `C4 - merged seasons come once each, newest first by the representing row, then by id descending`() {
        assertEquals(
            listOf(
                "-/2/grand_assault/alpha",
                "-/1/grand_assault/alpha",
                "-/1/total_assault/alpha",
                "2/-/grand_assault/bravo",
                "1/-/grand_assault/alpha",
                "3/2/total_assault/charlie",
                "2/3/total_assault/alpha",
                "1/-/total_assault/bravo",
                "BETA/-/total_assault/charlie",
                "M1/-/total_assault/alpha",
                "BETA/-/total_assault/alpha",
            ),
            seasons(""),
        )
        assertTrue(MISSING_SEASON in seasons(""), "a missing season stays")
    }

    @Test
    fun `C4 - a merged season has the Japanese row's id and both regions' numbers and times`() {
        val seasons = getJson("/api/v1/seasons").get("seasons").values()
        val merged = seasons.single { it.get("id").asLong() == seasonId("jp", "total_assault", 4) }
        assertTrue(!merged.get("global").isNull)
        assertEquals(seasonId("jp", "total_assault", 4), merged.get("id").asLong())
        assertEquals("2", merged.at("/jp/display").stringValue())
        assertEquals(Instant.ofEpochSecond(1603000000).toString(), merged.at("/jp/startsAt").stringValue())
        assertEquals("3", merged.at("/global/display").stringValue())
        assertEquals(Instant.ofEpochSecond(1612000000).toString(), merged.at("/global/startsAt").stringValue())
        assertEquals(Instant.ofEpochSecond(1612500000).toString(), merged.at("/global/endsAt").stringValue())
        assertTrue(
            seasons.none { it.get("id").asLong() == seasonId("global", "total_assault", 3) },
            "the paired global row is not a season of its own",
        )
        val globalOnly = seasons.single { it.get("id").asLong() == seasonId("global", "total_assault", 1) }
        assertTrue(globalOnly.get("jp").isNull)
        assertEquals("1", globalOnly.at("/global/display").stringValue())
        assertTrue(!merged.has("region") && !merged.has("display"), "no region of its own: $merged")
    }

    @Test
    fun `C4 - a season end stored as SchaleDB's no end reads as no end, on both sides of a merged season`() {
        // SchaleDB writes 4102412400 (2099-12-31T15:00Z) for a season whose end is not known yet.
        val noEnd = Instant.ofEpochSecond(4102412400)
        assertEquals(Instant.parse("2099-12-31T15:00:00Z"), noEnd)
        val updated =
            dsl
                .update(SEASONS)
                .set(SEASONS.ENDS_AT, noEnd.utc())
                .where(
                    SEASONS.ID.`in`(
                        seasonId("jp", "total_assault", 4),
                        seasonId("global", "total_assault", 3),
                        seasonId("global", "total_assault", 1),
                    ),
                ).execute()
        assertEquals(3, updated)

        val seasons = getJson("/api/v1/seasons").get("seasons").values()
        val merged = seasons.single { it.get("id").asLong() == seasonId("jp", "total_assault", 4) }
        assertTrue(merged.at("/jp/endsAt").isNull, "the representing row: $merged")
        assertTrue(merged.at("/global/endsAt").isNull, "the global partner: $merged")
        assertEquals(Instant.ofEpochSecond(1603000000).toString(), merged.at("/jp/startsAt").stringValue())
        val globalOnly = seasons.single { it.get("id").asLong() == seasonId("global", "total_assault", 1) }
        assertTrue(globalOnly.at("/global/endsAt").isNull, "a global-only season: $globalOnly")
        val other =
            seasons.single {
                it.get("content").stringValue() == "grand_assault" &&
                    !it.get("jp").isNull &&
                    it.at("/jp/display").stringValue() == "1"
            }
        assertEquals(Instant.ofEpochSecond(1605500000).toString(), other.at("/jp/endsAt").stringValue())
    }

    @Test
    fun `C4 - a season carries its times and, for grand assault only, the armor types`() {
        val seasons = getJson("/api/v1/seasons").get("seasons").values()
        val grand =
            seasons.single {
                it.get("content").stringValue() == "grand_assault" &&
                    !it.get("jp").isNull &&
                    it.at("/jp/display").stringValue() == "1"
            }
        assertEquals(Instant.ofEpochSecond(1605000000).toString(), grand.at("/jp/startsAt").stringValue())
        assertEquals(Instant.ofEpochSecond(1605500000).toString(), grand.at("/jp/endsAt").stringValue())
        assertEquals("outdoor", grand.get("terrain").stringValue())
        assertTrue(grand.get("id").asLong() > 0)
        assertEquals(
            listOf("light" to "insane", "heavy" to "torment", "special" to "torment"),
            grand.get("armorTypes").values().map {
                it.get("armorType").stringValue() to it.get("openDifficulty").stringValue()
            },
        )
        seasons.filter { it.get("content").stringValue() == "total_assault" }.forEach {
            assertTrue(it.get("armorTypes").isArray && it.get("armorTypes").size() == 0, "total assault: $it")
        }
    }

    @Test
    fun `C4 - seasons filter by lowercase codes, one at a time and together`() {
        assertEquals(7, seasons("content=total_assault").size)
        assertTrue(seasons("content=total_assault").all { it.contains("/total_assault/") })
        assertEquals(7, seasons("boss=alpha").size)
        assertTrue(seasons("boss=alpha").all { it.endsWith("/alpha") })
        assertEquals(
            listOf(
                "-/1/total_assault/alpha",
                "2/3/total_assault/alpha",
                "M1/-/total_assault/alpha",
                "BETA/-/total_assault/alpha",
            ),
            seasons("content=total_assault&boss=alpha"),
        )
        assertEquals(4, seasons("content=grand_assault").size)
        assertEquals(emptyList<String>(), seasons("boss=zulu"), "an unknown boss key is an empty list")
        // There is no region filter any more (spec v1.25); like any unknown parameter it is ignored.
        assertEquals(seasons(""), seasons("region=jp"))
    }

    @Test
    fun `C4 - every content code is accepted`() {
        Content.entries.forEach { assertTrue(seasons("content=${it.code}").isNotEmpty(), it.code) }
    }

    @Test
    fun `C4 - an unknown content is a 400 problem`() {
        listOf("content=x", "content=TOTAL_ASSAULT").forEach { query ->
            mockMvc.get("/api/v1/seasons?$query").andExpect {
                status { isBadRequest() }
                content { contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON) }
                jsonPath("$.status") { value(400) }
            }
        }
    }

    // -----------------------------------------------------------------------------------------
    // API document
    // -----------------------------------------------------------------------------------------

    @Test
    fun `the API document lists the lowercase codes as enums`() {
        val document = getJson("/v3/api-docs")
        val codeLists =
            listOf(
                Role.entries,
                AttackType.entries,
                ArmorType.entries,
                TacticRole.entries,
                Terrain.entries,
                Region.entries,
                Content.entries,
                Difficulty.entries,
            ).map { entries -> entries.map { it.code } } +
                // The account API's codes (plan step 5, section 6).
                listOf(
                    AccountRole.entries,
                    Provider.entries,
                    PendingReason.entries,
                    // The 명함 (spec 6.2).
                    NamecardBackground.entries,
                    NamecardLineMode.entries,
                ).map { entries ->
                    entries.map { it.code }
                } +
                // The tactic API's codes (plan step 6, sections 3 and 7).
                listOf(
                    Slot.entries,
                    Visibility.entries,
                    TacticReason.entries,
                    // The public list's parameters (plan step 11, sections 4 and 5).
                    GradeMatch.entries,
                    TacticSort.entries,
                    // My tactics order (direction.md 41).
                    MyTacticSort.entries,
                ).map { entries -> entries.map { it.code } } +
                // The palette's gimmick categories (plan step 8, section 3.3).
                listOf(GimmickCategory.entries.map { it.code }) +
                // The EX step tags' badges and mode states (spec 6.2 "EX 단계 태그").
                listOf(ExTagMark.entries, ExTagModeState.entries).map { entries -> entries.map { it.code } } +
                // The 미래시 codes (spec 8 `GET /forecast`) and the confirmed schedule admin API's
                // (plan 2026-11-29-future-schedule, section 5).
                listOf(
                    ForecastGroup.entries,
                    ForecastState.entries,
                    ScheduleKind.entries,
                    ScheduleRegion.entries,
                    EventRunType.entries,
                    PickupRunType.entries,
                    // A 리콜렉트·앙코르 run's mode (plan 4.8).
                    RecollectMode.entries,
                    DungeonType.entries,
                    // The pickup band's kind (design standard 43.5 item 6).
                    RecruitKind.entries,
                    // The boss attack type (spec 5 "공격 타입 (boss)").
                    BossAttackType.entries,
                    // A main story chapter's half (spec 6.2 v1.219).
                    MainStoryHalf.entries,
                    // A campaign entry's areas (spec 6.2 v1.283).
                    CampaignArea.entries,
                ).map { entries -> entries.map { it.code } } +
                listOf(ScheduleReason.entries.map { it.code }) +
                // 쿠폰's reward kinds (design standard 89.7).
                listOf(CouponRewardItem.entries.map { it.code }) +
                // The home box 「쿠폰 · 접속 선물」 (design standard 105).
                listOf(HomeOfferKind.entries.map { it.code }) +
                // The report reasons (spec 11.4).
                listOf(ReportReason.entries.map { it.code }) +
                // 내 모집 기록 (spec 8, Step 11i).
                listOf(
                    BannerType.entries,
                    StackScope.entries,
                    PityTag.entries,
                    PitySource.entries,
                    StudentKind.entries,
                    ManualReason.entries,
                    WarningCode.entries,
                    // New 학생을 내 학생에 (old-rule plan 7.3).
                    AddNewStudents.entries,
                    EventMatchRule.entries,
                    // 제안/문의 (spec 8, Step 11k).
                    InquiryKind.entries,
                    InquiryStatus.entries,
                ).map { entries -> entries.map { it.code } } +
                // 내 학생's position (my students plan 3).
                listOf(Position.entries.map { it.code }) +
                // The student detail (Step 12 plan A6).
                listOf(
                    TerrainAptitude.entries,
                    SkillKind.entries,
                    GiftGrade.entries,
                    // 이벤트 스테이지 (spec 7).
                    EventStageKind.entries,
                    EventStageArmor.entries,
                    EventStageMark.entries,
                    // 스테이지 상세 (spec 7 "Stage details").
                    RewardKind.entries,
                    StageRewardType.entries,
                    EnemySize.entries,
                    // 보스 정보 (boss info plan 6).
                    BossSkillKind.entries,
                    HpBarSource.entries,
                    // The boss rewards (V82).
                    mollu.archive.basedata.RewardKind.entries,
                    RaidGrade.entries,
                    // 모집 추천 (recruitment guide plan 5).
                    PickupGroup.entries,
                    PickupVerdict.entries,
                    PickupRunKind.entries,
                    PickupRunState.entries,
                ).map { entries -> entries.map { it.code } } +
                listOf(RankServer.entries.map { it.code }) +
                // 보스 통계's rank groups (japan ranking stats plan 11): `within` and `rankGroups[].within`.
                listOf(listOf("platinum"), listOf("top1000", "platinum"))
        val enums = enums(document)
        assertTrue(enums.isNotEmpty())
        enums.forEach { assertTrue(it.filterNotNull() in codeLists, "not a list of codes: $it") }

        // A nullable code lists null too: under JSON Schema 2020-12 `enum` alone limits the values.
        val schemas = document.at("/components/schemas")
        listOf(
            "StudentResponse" to "tacticRole",
            "StudentResponse" to "position",
            "StudentResponse" to "recruitKind",
            "BossResponse" to "subArmorType",
            "BossResponse" to "maxDifficultyJp",
            "BossResponse" to "maxDifficultyGlobal",
            "BossResponse" to "attackType",
            "BossResponse" to "attackTypeInsane",
        ).forEach { (schema, property) ->
            val enum = schemas.at("/$schema/properties/$property/enum").values().toList()
            assertTrue(enum.last().isNull && enum.dropLast(1).none { it.isNull }, "$schema.$property: $enum")
        }
        assertTrue(enums.all { values -> values.last() == null || null !in values })
        assertTrue(schemas.at("/StudentResponse/properties/role/enum").values().none { it.isNull }, "not nullable")

        val parameters = document.at("/paths/~1api~1v1~1seasons/get/parameters").values()

        fun parameterEnum(name: String) =
            parameters
                .single {
                    it
                        .get(
                            "name",
                        ).stringValue() == name
                }.at("/schema/enum")
                .values()
                .map { it.stringValue() }
        assertTrue(parameters.none { it.get("name").stringValue() == "region" }, "no region filter (spec v1.25)")
        assertEquals(Content.entries.map { it.code }, parameterEnum("content"))
    }

    // -----------------------------------------------------------------------------------------

    private fun getJson(url: String): JsonNode {
        val body =
            mockMvc
                .get(url)
                .andExpect {
                    status { isOk() }
                    content { contentTypeCompatibleWith(MediaType.APPLICATION_JSON) }
                }.andReturn()
                .response
                .getContentAsString(Charsets.UTF_8)
        return BaseDataJson.mapper.readTree(body)
    }

    /**
     * The seasons for [query] as "jp/global/content/bossKey", in response order: each side its
     * display number, or - without one.
     */
    private fun seasons(query: String): List<String> =
        getJson("/api/v1/seasons?$query").get("seasons").values().map {
            val jp =
                it
                    .get("jp")
                    .takeUnless(JsonNode::isNull)
                    ?.get("display")
                    ?.stringValue() ?: "-"
            val global =
                it
                    .get("global")
                    .takeUnless(JsonNode::isNull)
                    ?.get("display")
                    ?.stringValue() ?: "-"
            listOf(jp, global, it.get("content").stringValue(), it.get("bossKey").stringValue()).joinToString("/")
        }

    private fun seasonId(
        region: String,
        content: String,
        externalId: Int,
    ): Long =
        dsl
            .select(SEASONS.ID)
            .from(SEASONS)
            .where(SEASONS.REGION.eq(region), SEASONS.CONTENT.eq(content), SEASONS.EXTERNAL_ID.eq(externalId))
            .fetchSingle()
            .value1()!!

    /** Every `enum` array in [node], as lists of strings; a JSON null stays null. */
    private fun enums(node: JsonNode): List<List<String?>> =
        buildList {
            if (node.isObject) {
                node.get("enum")?.takeIf { it.isArray }?.let {
                    add(it.values().map { value -> if (value.isNull) null else value.stringValue() })
                }
            }
            node.values().forEach { addAll(enums(it)) }
        }

    companion object {
        /** Rows that the setup marks as missing from the source. */
        const val MISSING_STUDENT = 91002
        const val MISSING_BOSS = "bravo"
        const val MISSING_SEASON = "2/-/grand_assault/bravo"

        /** The fields of GET /students/{id} that the list item does not have. */
        val DETAIL_ONLY =
            listOf(
                "portraitUrl",
                "portraitBox",
                "shortAliases",
                "schoolEmblemUrl",
                "club",
                "clubName",
                "familyName",
                "profile",
                "alts",
                "stats",
                "weapon",
                "equipment",
                "gear",
                "skills",
                "favoriteGifts",
            )
    }
}
