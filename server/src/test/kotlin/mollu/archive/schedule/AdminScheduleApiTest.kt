package mollu.archive.schedule

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.basedata.BossAttackType
import mollu.archive.jooq.tables.references.FORECAST_BASELINES
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The confirmed schedule admin API (plan 2026-11-29-future-schedule, sections 5 and 8: the draft
 * check, the replace by notice, the Japan base dates) through MockMvc and the security filters.
 * The base data is [TacticTestData]'s: students 10001 and 20001, boss alpha (both contents) and
 * bravo (total assault only).
 */
class AdminScheduleApiTest : TacticDbTest() {
    private val json = JsonMapper.builder().build()
    private var adminId = 0L

    @BeforeEach
    fun clearSchedule() {
        dsl.execute(
            "truncate table schedule_entries, forecast_baselines, schedule_observations, game_events, story_pictures",
        )
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun JsonNode.items(): List<JsonNode> = (0 until size()).map { get(it) }

    private fun body(response: MockHttpServletResponse): JsonNode =
        json.readTree(response.getContentAsString(Charsets.UTF_8))

    private fun send(
        method: String,
        path: String,
        content: String,
    ): ResultActionsDsl {
        val setup: org.springframework.test.web.servlet.MockHttpServletRequestDsl.() -> Unit = {
            with(admin())
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            this.content = content
        }
        return when (method) {
            "POST" -> mockMvc.post(path, dsl = setup)
            else -> mockMvc.put(path, dsl = setup)
        }
    }

    private fun preview(content: String) = send("POST", PREVIEW, content)

    private fun save(content: String) = send("PUT", SCHEDULE, content)

    /** The refused fields of a 400, as `reason path`. */
    private fun refusals(
        actions: ResultActionsDsl,
        code: String = "scheduleRejected",
    ): List<String> {
        val response = actions.andExpect { problem(400, code) }.andReturn().response
        return body(response)["errors"].items().map { "${it["reason"].asString()} ${it["path"].asString()}" }
    }

    @Test
    fun `a preview shows the checked entries with their names and stores nothing`() {
        insertEvent(844, "테스트 이벤트")
        val response =
            preview(KR_DRAFT)
                .andExpect { status { isOk() } }
                .andReturn()
                .response
        val answer = body(response)
        val notice = answer["notice"]
        assertEquals(KR_URL, notice["sourceUrl"].asString())
        assertEquals("2026-01-01", notice["noticeDate"].asString())
        assertEquals("kr", notice["region"].asString())
        assertTrue(notice["savedAt"].isNull)
        // By start; times in Korean time, the after-maintenance flag false when left out.
        assertEquals(
            listOf("event", "pickup", "main_story", "other", "grand_assault"),
            notice["entries"].items().map { it["kind"].asString() },
        )
        val pickup = notice["entries"][1]
        assertEquals("2026-01-02T15:00+09:00", pickup["startsAt"].asString())
        assertEquals(true, pickup["eventBound"].asBoolean())
        val grandAssault = notice["entries"][4]
        assertEquals(false, grandAssault["afterMaintenance"].asBoolean())
        assertEquals(listOf("heavy", "light"), grandAssault["armorTypes"].items().map { it.asString() })
        assertTrue(notice["entries"][2]["endsAt"].isNull)

        val names = answer["names"]
        assertEquals("학생10001", names["students"][0]["name"].asString())
        assertEquals("보스 alpha", names["bosses"][0]["name"].asString())
        assertEquals("테스트 이벤트", names["events"][0]["name"].asString())
        assertEquals(0, dsl.fetchCount(SCHEDULE_ENTRIES))
    }

    @Test
    fun `a save replaces the notice's entries, and the list and delete go by notice`() {
        insertEvent(844, "테스트 이벤트")
        save(KR_DRAFT).andExpect {
            status { isOk() }
            jsonPath("$.replaced") { value(0) }
        }
        assertEquals(5, dsl.fetchCount(SCHEDULE_ENTRIES))
        // Only the checked fields are stored, as details without the common ones.
        assertEquals(
            json.readTree("""{"label":"출석 이벤트"}"""),
            dsl
                .select(SCHEDULE_ENTRIES.DETAILS)
                .from(SCHEDULE_ENTRIES)
                .where(SCHEDULE_ENTRIES.KIND.eq("other"))
                .fetchOne()!!
                .value1()!!
                .data()
                .let(json::readTree),
        )

        // The same address again replaces all of them.
        val shorter = draft(KR_URL, entries = listOf(TOTAL_ASSAULT))
        save(shorter).andExpect { jsonPath("$.replaced") { value(5) } }
        assertEquals(1, dsl.fetchCount(SCHEDULE_ENTRIES))
        save(draft(KR_URL_2, noticeDate = "2026-01-15", entries = listOf(PICKUP_ALONE)))

        val listed =
            body(
                mockMvc
                    .get(SCHEDULE) { with(admin()) }
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            )
        assertEquals(listOf(KR_URL_2, KR_URL), listed["notices"].items().map { it["sourceUrl"].asString() })
        assertEquals("total_assault", listed["notices"][1]["entries"][0]["kind"].asString())
        assertEquals(0, listed["unreadable"].asInt())
        assertEquals(setOf("보스 alpha"), listed["names"]["bosses"].items().map { it["name"].asString() }.toSet())

        mockMvc
            .delete(SCHEDULE) {
                with(admin())
                with(mockMvc.withCsrf())
                param("sourceUrl", KR_URL)
            }.andExpect { status { isNoContent() } }
        assertEquals(1, dsl.fetchCount(SCHEDULE_ENTRIES))
        mockMvc
            .delete(SCHEDULE) {
                with(admin())
                with(mockMvc.withCsrf())
                param("sourceUrl", KR_URL)
            }.andExpect { problem(404, "scheduleNoticeNotFound") }
    }

    @Test
    fun `the draft's shape is read strictly`() {
        val cases =
            mapOf(
                "unknownProperty /entries/0/note" to
                    draft(KR_URL, entries = listOf(TOTAL_ASSAULT.dropLast(1) + ""","note":"x"}""")),
                "unknownKind /entries/0" to draft(KR_URL, entries = listOf("""{"kind":"raid","startsAt":"$START"}""")),
                "invalidValue /entries/0/volume" to
                    draft(
                        KR_URL,
                        entries =
                            listOf(
                                """{"kind":"main_story","startsAt":"$START","part":2,"volume":9,"chapter":1}""",
                            ),
                    ),
                "invalidValue /entries/0/startsAt" to
                    draft(KR_URL, entries = listOf("""{"kind":"other","startsAt":20260102,"label":"x"}""")),
                "invalidValue /entries/0/chapter" to
                    draft(
                        KR_URL,
                        entries = listOf("""{"kind":"main_story","startsAt":"$START","part":2,"volume":"Vol.9"}"""),
                    ),
                "invalidValue /region" to draft(KR_URL, region = "\"global\"", entries = listOf(TOTAL_ASSAULT)),
                "malformedJson " to """{"sourceUrl": """,
            )
        for ((expected, content) in cases) {
            assertEquals(listOf(expected), refusals(preview(content)), content)
        }
        assertEquals(0, dsl.fetchCount(SCHEDULE_ENTRIES))
    }

    @Test
    fun `the check refuses every broken field of a draft at once`() {
        val entries =
            listOf(
                // Unknown student, a repeated one, and eventBound with no event of that start.
                """{"kind":"pickup","startsAt":"$START","endsAt":"$END","studentIds":[10001,10001,99999],""" +
                    """"runType":"first","eventBound":true}""",
                // The end before the start, an unknown boss.
                """{"kind":"total_assault","startsAt":"$END","endsAt":"$START","bossKey":"nobody","terrain":"street"}""",
                // Bravo has no grand assault; a repeated armor type.
                """{"kind":"grand_assault","startsAt":"$START","endsAt":"$END","bossKey":"${TacticTestData.BRAVO}",""" +
                    """"terrain":"indoor","armorTypes":["light","light"]}""",
                // A time in UTC, no end where one is needed.
                """{"kind":"time_attack","startsAt":"2026-01-02T06:00Z","timeAttackId":null,""" +
                    """"dungeonType":"escort","terrain":"street","armorTypes":["heavy"]}""",
                // An event that is not in the event schedule; an end only a permanent one may leave out.
                """{"kind":"event","startsAt":"2026-01-03T15:00+09:00","eventId":5555,"runType":"first"}""",
                """{"kind":"other","startsAt":"$START","label":"${"가".repeat(41)}"}""",
            )
        assertEquals(
            listOf(
                "invalidSourceUrl /sourceUrl",
                "invalidDate /noticeDate",
                "duplicateId /entries/0/studentIds/1",
                "unknownStudent /entries/0/studentIds/2",
                "noEventToBind /entries/0/eventBound",
                "endNotAfterStart /entries/1/endsAt",
                "unknownBoss /entries/1/bossKey",
                "contentNotForBoss /entries/2/bossKey",
                "duplicateId /entries/2/armorTypes/1",
                "invalidTime /entries/3/startsAt",
                "endRequired /entries/3/endsAt",
                "endRequired /entries/4/endsAt",
                "unknownEvent /entries/4/eventId",
                "invalidText /entries/5/label",
            ),
            refusals(save(draft("https://forum.nexon.com/other/1", noticeDate = "2026-02-30", entries = entries))),
        )
        assertEquals(0, dsl.fetchCount(SCHEDULE_ENTRIES))
    }

    /** Spec 6.2 v1.185: a 전술 대회 entry has a season from 1 and, optionally, one of the twelve map keys. */
    @Test
    fun `a tactical challenge entry takes a season and an optional map key of the twelve`() {
        val bad =
            listOf(
                """{"kind":"tactical_challenge","startsAt":"$START","endsAt":"$END","season":0,"mapKey":null}""",
                """{"kind":"tactical_challenge","startsAt":"$START","endsAt":"$END","season":3,"mapKey":"Street_05"}""",
            )
        assertEquals(
            listOf("invalidValue /entries/0/season", "invalidValue /entries/1/mapKey"),
            refusals(save(draft(KR_URL, entries = bad))),
        )
        val good =
            listOf(
                """{"kind":"tactical_challenge","startsAt":"$START","endsAt":"$END","season":3,"mapKey":"Street_02"}""",
                """{"kind":"tactical_challenge","startsAt":"$START","endsAt":"$END","season":4,"mapKey":null}""",
            )
        save(draft(KR_URL, entries = good)).andExpect { status { isOk() } }
        assertEquals(
            listOf("""{"mapKey": "Street_02", "season": 3}""", """{"mapKey": null, "season": 4}"""),
            dsl
                .select(SCHEDULE_ENTRIES.DETAILS)
                .from(SCHEDULE_ENTRIES)
                .orderBy(SCHEDULE_ENTRIES.ID)
                .fetch { it.value1()!!.data() },
        )
    }

    /**
     * Spec 4.1 "전술 대회 terrain": an optional terrain, one of the three, that agrees with the map
     * key's prefix when both are given; stored only when given.
     */
    @Test
    fun `a tactical challenge entry takes an optional terrain that agrees with its map key`() {
        assertEquals(
            listOf("invalidValue /entries/0/terrain"),
            refusals(
                save(
                    draft(
                        KR_URL,
                        entries =
                            listOf(
                                """{"kind":"tactical_challenge","startsAt":"$START","season":3,"mapKey":null,"terrain":"sky"}""",
                            ),
                    ),
                ),
            ),
        )
        assertEquals(
            listOf("invalidValue /entries/0/terrain"),
            refusals(
                save(
                    draft(
                        KR_URL,
                        entries =
                            listOf(
                                """{"kind":"tactical_challenge","startsAt":"$START","season":3,""" +
                                    """"mapKey":"Street_02","terrain":"indoor"}""",
                            ),
                    ),
                ),
            ),
        )
        val good =
            listOf(
                """{"kind":"tactical_challenge","startsAt":"$START","season":3,"mapKey":null,"terrain":"outdoor"}""",
                """{"kind":"tactical_challenge","startsAt":"$START","season":4,"mapKey":"Street_02","terrain":"street"}""",
                """{"kind":"tactical_challenge","startsAt":"$START","season":5,"mapKey":null}""",
            )
        val answer = body(preview(draft(KR_URL, entries = good)).andExpect { status { isOk() } }.andReturn().response)
        assertEquals(
            listOf("outdoor", "street", "null"),
            answer["notice"]["entries"].items().map { entry ->
                entry["terrain"]?.takeUnless { it.isNull }?.asString() ?: "null"
            },
        )
        save(draft(KR_URL, entries = good)).andExpect { status { isOk() } }
        assertEquals(
            listOf(
                """{"mapKey": null, "season": 3, "terrain": "outdoor"}""",
                """{"mapKey": "Street_02", "season": 4, "terrain": "street"}""",
                """{"mapKey": null, "season": 5}""",
            ),
            dsl
                .select(SCHEDULE_ENTRIES.DETAILS)
                .from(SCHEDULE_ENTRIES)
                .orderBy(SCHEDULE_ENTRIES.ID)
                .fetch { it.value1()!!.data() },
        )
    }

    /**
     * Plan 2026-12-22-tactical-challenge-jp-forecast 3.1, 3.3: a season may have no end; a Japanese
     * season may carry an anchor, exactly one of an event and a pickup's students; a Korean one may not.
     */
    @Test
    fun `a tactical challenge season may have no end, and only a Japanese one takes an anchor`() {
        insertEvent(844, "테스트 이벤트")
        val open = """{"kind":"tactical_challenge","startsAt":"$START","season":11,"mapKey":null}"""
        save(draft(KR_URL, entries = listOf(open))).andExpect { status { isOk() } }
        assertNull(
            dsl
                .select(SCHEDULE_ENTRIES.ENDS_AT)
                .from(SCHEDULE_ENTRIES)
                .fetchOne()!!
                .value1(),
        )

        fun season(anchor: String) =
            """{"kind":"tactical_challenge","startsAt":"$START","season":20,"mapKey":null,"anchor":$anchor}"""
        assertEquals(
            listOf("anchorNotForRegion /entries/0/anchor"),
            refusals(save(draft(KR_URL_2, entries = listOf(season("""{"eventId":844}"""))))),
        )
        val bad =
            listOf(
                season("""{"eventId":844,"pickupStudents":[10001]}"""),
                season("{}"),
                season("""{"eventId":5555}"""),
                season("""{"eventId":20000}"""),
                season("""{"pickupStudents":[10001,10001,99999]}"""),
                season("""{"pickupStudents":[]}"""),
            )
        assertEquals(
            listOf(
                "invalidValue /entries/0/anchor",
                "invalidValue /entries/1/anchor",
                "unknownEvent /entries/2/anchor/eventId",
                "numberOutOfRange /entries/3/anchor/eventId",
                "duplicateId /entries/4/anchor/pickupStudents/1",
                "unknownStudent /entries/4/anchor/pickupStudents/2",
                "invalidValue /entries/5/anchor/pickupStudents",
            ),
            refusals(save(draft(JP_URL, region = "\"jp\"", entries = bad))),
        )
        val good =
            listOf(
                season("""{"eventId":10844}"""),
                season("""{"pickupStudents":[20001,10001]}"""),
                """{"kind":"tactical_challenge","startsAt":"$START","endsAt":"$END","season":21,"mapKey":null}""",
            )
        val response =
            preview(draft(JP_URL, region = "\"jp\"", entries = good))
                .andExpect { status { isOk() } }
                .andReturn()
                .response
        val answer = body(response)
        assertEquals(10844, answer["notice"]["entries"][0]["anchor"]["eventId"].asInt())
        assertEquals("테스트 이벤트", answer["names"]["events"][0]["name"].asString())
        assertEquals(listOf(10001, 20001), answer["names"]["students"].items().map { it["id"].asInt() })
        save(draft(JP_URL, region = "\"jp\"", entries = good)).andExpect { status { isOk() } }
        assertEquals(
            listOf(
                """{"anchor": {"eventId": 10844}, "mapKey": null, "season": 20}""",
                """{"anchor": {"pickupStudents": [20001, 10001]}, "mapKey": null, "season": 20}""",
                """{"mapKey": null, "season": 21}""",
            ),
            dsl
                .select(SCHEDULE_ENTRIES.DETAILS)
                .from(SCHEDULE_ENTRIES)
                .where(SCHEDULE_ENTRIES.REGION.eq("jp"))
                .orderBy(SCHEDULE_ENTRIES.ID)
                .fetch { it.value1()!!.data() },
        )
    }

    /** Home plan 3a: a maintenance window needs its end and comes from Korean notices only. */
    @Test
    fun `a maintenance window takes a start and an end, on Korean notices only`() {
        val window = """{"kind":"maintenance","startsAt":"$START","endsAt":"$END"}"""
        assertEquals(
            listOf("endRequired /entries/0/endsAt"),
            refusals(
                save(draft(KR_URL, entries = listOf("""{"kind":"maintenance","startsAt":"$START","endsAt":null}"""))),
            ),
        )
        assertEquals(
            listOf("kindNotForRegion /entries/0/kind"),
            refusals(save(draft(JP_URL, region = "\"jp\"", entries = listOf(window)))),
        )
        save(draft(KR_URL, entries = listOf(window))).andExpect { status { isOk() } }
        assertEquals(
            listOf("maintenance" to "{}"),
            dsl
                .select(SCHEDULE_ENTRIES.KIND, SCHEDULE_ENTRIES.DETAILS)
                .from(SCHEDULE_ENTRIES)
                .fetch { it.value1()!! to it.value2()!!.data() },
        )
    }

    /** Spec 4.1 v1.283: a campaign row is entered, re-entered and deleted as its notice. */
    @Test
    fun `a campaign is saved, replaced and deleted with its notice`() {
        fun campaign(
            areas: String,
            multiplier: Int,
            start: String = "2026-12-22T04:00+09:00",
            end: String = "2026-12-29T03:59+09:00",
        ) = """{"kind":"campaign","startsAt":"$start","endsAt":"$end","areas":[$areas],"multiplier":$multiplier}"""

        fun stored() =
            dsl
                .select(SCHEDULE_ENTRIES.KIND, SCHEDULE_ENTRIES.DETAILS)
                .from(SCHEDULE_ENTRIES)
                .orderBy(SCHEDULE_ENTRIES.STARTS_AT)
                .fetch { it.value1()!! to it.value2()!!.data() }

        save(draft(KR_URL, entries = listOf(campaign(""""bounty","scrimmage"""", 3))))
            .andExpect { status { isOk() } }
        assertEquals(listOf("campaign" to """{"areas": ["bounty", "scrimmage"], "multiplier": 3}"""), stored())
        val listed =
            body(
                mockMvc
                    .get(SCHEDULE) { with(admin()) }
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            )
        val entry = listed["notices"][0]["entries"][0]
        assertEquals(listOf("bounty", "scrimmage"), entry["areas"].items().map { it.asString() })
        assertEquals(3, entry["multiplier"].asInt())
        assertEquals("2026-12-29T03:59+09:00", entry["endsAt"].asString())

        // Saving the notice again replaces its rows: one period becomes two.
        save(
            draft(
                KR_URL,
                entries =
                    listOf(
                        campaign(""""account_exp"""", 2, "2026-12-26T04:00+09:00", "2026-12-28T03:59+09:00"),
                        campaign(""""mission_hard"""", 2),
                    ),
            ),
        ).andExpect { status { isOk() } }
        assertEquals(
            listOf(
                "campaign" to """{"areas": ["mission_hard"], "multiplier": 2}""",
                "campaign" to """{"areas": ["account_exp"], "multiplier": 2}""",
            ),
            stored(),
        )

        mockMvc
            .delete(SCHEDULE) {
                with(admin())
                with(mockMvc.withCsrf())
                param("sourceUrl", KR_URL)
            }.andExpect { status { isNoContent() } }
        assertEquals(0, dsl.fetchCount(SCHEDULE_ENTRIES))
    }

    @Test
    fun `a campaign is refused without areas, with a repeat, a multiplier out of range, no end or from Japan`() {
        val entries =
            listOf(
                """{"kind":"campaign","startsAt":"$START","endsAt":"$END","areas":[],"multiplier":2}""",
                """{"kind":"campaign","startsAt":"$START","endsAt":"$END","areas":["bounty","commission","bounty"],""" +
                    """"multiplier":2}""",
                """{"kind":"campaign","startsAt":"$START","endsAt":"$END","areas":["schedule"],"multiplier":1}""",
                """{"kind":"campaign","startsAt":"$START","endsAt":"$END","areas":["schedule"],"multiplier":10}""",
                """{"kind":"campaign","startsAt":"$START","endsAt":null,"areas":["schedule"],"multiplier":2}""",
            )
        assertEquals(
            listOf(
                "invalidValue /entries/0/areas",
                "duplicateId /entries/1/areas/2",
                "numberOutOfRange /entries/2/multiplier",
                "numberOutOfRange /entries/3/multiplier",
                "endRequired /entries/4/endsAt",
            ),
            refusals(preview(draft(KR_URL, entries = entries))),
        )
        val bounty = """{"kind":"campaign","startsAt":"$START","endsAt":"$END","areas":["bounty"],"multiplier":2}"""
        assertEquals(
            listOf("kindNotForRegion /entries/0/kind"),
            refusals(save(draft(JP_URL, region = "\"jp\"", entries = listOf(bounty)))),
        )
        assertEquals(
            listOf("invalidValue /entries/0/areas/0"),
            refusals(preview(draft(KR_URL, entries = listOf(bounty.replace("bounty", "raid"))))),
        )
        assertEquals(0, dsl.fetchCount(SCHEDULE_ENTRIES))
    }

    /** Plan 4.8: a 리콜렉트 or 앙코르 run, from a Korean or a Japanese notice, with its candidates. */
    @Test
    fun `a recollect run is saved from Korean and Japanese notices with its candidates in order`() {
        fun run(
            mode: String,
            students: String,
            end: String? = "\"$END\"",
        ) = """{"kind":"recollect","startsAt":"$START","endsAt":$end,"mode":"$mode","studentIds":[$students]}"""

        val answer =
            body(
                preview(draft(KR_URL, entries = listOf(run("recollect", "20001,10001"))))
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            )
        val entry = answer["notice"]["entries"][0]
        assertEquals("recollect", entry["mode"].asString())
        assertEquals(listOf(20001, 10001), entry["studentIds"].items().map { it.asInt() })
        assertEquals(
            setOf("학생10001", "학생20001"),
            answer["names"]["students"].items().map { it["name"].asString() }.toSet(),
        )

        save(draft(KR_URL, entries = listOf(run("recollect", "20001,10001")))).andExpect { status { isOk() } }
        save(draft(JP_URL, region = "\"jp\"", entries = listOf(run("encore", "10001")))).andExpect { status { isOk() } }
        assertEquals(
            listOf(
                Triple("kr", "recollect", """{"mode": "recollect", "studentIds": [20001, 10001]}"""),
                Triple("jp", "recollect", """{"mode": "encore", "studentIds": [10001]}"""),
            ),
            dsl
                .select(SCHEDULE_ENTRIES.REGION, SCHEDULE_ENTRIES.KIND, SCHEDULE_ENTRIES.DETAILS)
                .from(SCHEDULE_ENTRIES)
                .orderBy(SCHEDULE_ENTRIES.REGION.desc())
                .fetch { Triple(it.value1()!!, it.value2()!!, it.value3()!!.data()) },
        )

        assertEquals(
            listOf(
                "endRequired /entries/0/endsAt",
                "invalidValue /entries/1/studentIds",
                "duplicateId /entries/2/studentIds/1",
                "unknownStudent /entries/2/studentIds/2",
            ),
            refusals(
                preview(
                    draft(
                        KR_URL,
                        entries =
                            listOf(
                                run("recollect", "10001", end = "null"),
                                run("encore", ""),
                                run("encore", "10001,10001,999"),
                            ),
                    ),
                ),
            ),
        )
        assertEquals(
            listOf("invalidValue /entries/0/mode"),
            refusals(preview(draft(KR_URL, entries = listOf(run("archive", "10001"))))),
        )
    }

    @Test
    fun `an event ID is SchaleDB's, or a rerun's own ID that only a rerun may carry`() {
        insertEvent(844, "테스트 이벤트")

        fun event(
            id: Int,
            runType: String,
        ) = """{"kind":"event","startsAt":"$START","endsAt":"$END","eventId":$id,"runType":"$runType"}"""
        val entries =
            listOf(
                event(844, "first"),
                event(10844, "rerun"),
                event(10844, "first"),
                event(10845, "rerun"),
                event(0, "first"),
                event(10000, "rerun"),
                event(20000, "rerun"),
            )
        assertEquals(
            listOf(
                "rerunIdNotRerun /entries/2/runType",
                "unknownEvent /entries/3/eventId",
                "numberOutOfRange /entries/4/eventId",
                "numberOutOfRange /entries/5/eventId",
                "numberOutOfRange /entries/6/eventId",
            ),
            refusals(preview(draft(KR_URL, entries = entries))),
        )

        // A rerun's own ID is shown with its event's name, in the preview and in the saved list.
        val named = listOf(event(10844, "rerun"))

        fun eventNames(response: MockHttpServletResponse) =
            body(response)["names"]["events"].items().map { "${it["id"].asInt()} ${it["name"].asString()}" }
        assertEquals(
            listOf("10844 테스트 이벤트"),
            eventNames(preview(draft(KR_URL, entries = named)).andExpect { status { isOk() } }.andReturn().response),
        )
        save(draft(KR_URL, entries = named)).andExpect { status { isOk() } }
        assertEquals(
            listOf("10844 테스트 이벤트"),
            eventNames(
                mockMvc
                    .get(SCHEDULE) { with(admin()) }
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            ),
        )
        assertEquals(
            10844,
            body(
                mockMvc.get(SCHEDULE) { with(admin()) }.andReturn().response,
            )["notices"][0]["entries"][0]["eventId"].asInt(),
        )
    }

    /** Spec 6.2 v1.187: the volume is the label the Korean game shows, 1 to 40 characters on one line, trimmed. */
    @Test
    fun `a main story volume is a text label`() {
        val story = { volume: String ->
            """{"kind":"main_story","startsAt":"$START","part":2,"endsAt":null,"volume":$volume,"chapter":2}"""
        }
        for (bad in listOf("\"\"", "\" Vol.1\"", "\"Vol.1\\n편\"", "\"" + "가".repeat(41) + "\"")) {
            assertEquals(
                listOf("invalidText /entries/0/volume"),
                refusals(preview(draft(KR_URL, entries = listOf(story(bad))))),
                bad,
            )
        }
        save(draft(KR_URL, entries = listOf(story("\"Ex. 로어추적 편\"")))).andExpect { status { isOk() } }
        assertEquals(
            "Ex. 로어추적 편",
            body(
                mockMvc.get(SCHEDULE) { with(admin()) }.andReturn().response,
            )["notices"][0]["entries"][0]["volume"].asString(),
        )
    }

    /** Spec 6.2, 8 v1.219: part, half, the titles and originals, and a picture key that is uploaded. */
    @Test
    fun `a main story has its part, half, titles, originals and an uploaded picture key`() {
        dsl.execute(
            "insert into raid_pictures (kind, name, storage_key, source_url, copied_from, created_at, updated_at) " +
                "values ('main-volume', 'vol-4', 'stories/main-volume/vol-4-0123456789ab.webp', 'upload', 'upload', " +
                "now(), now()) on conflict do nothing",
        )
        dsl.execute(
            "insert into story_pictures (name, kind, storage_key, source_url, taken_down, created_at, updated_at) " +
                "values ('kr-p2-vol2-test-c1-first', 'main_chapter', " +
                "'stories/main-chapter/kr-p2-vol2-test-c1-first-0123456789ab.webp', 'https://example.com/n', false, " +
                "now(), now()), " +
                "('kr-p2-vol2-test-c2', 'main_chapter', null, null, false, now(), now()), " +
                "('kr-p2-vol2-test-c3', 'main_chapter', " +
                "'stories/main-chapter/kr-p2-vol2-test-c3-0123456789ab.webp', 'https://example.com/n', true, now(), now())",
        )
        val story = { fields: String ->
            """{"kind":"main_story","startsAt":"$START","part":2,"volume":"Vol.2 가짜 편","chapter":1$fields}"""
        }
        val long = "가".repeat(61)
        val cases =
            mapOf(
                story(""","chapterTitle":"$long"""") to "invalidText /entries/0/chapterTitle",
                story(""","chapterTitle":" 앞 공백"""") to "invalidText /entries/0/chapterTitle",
                story(""","volumeOriginal":"${"가".repeat(41)}"""") to "invalidText /entries/0/volumeOriginal",
                story(""","chapterTitleOriginal":"$long"""") to "invalidText /entries/0/chapterTitleOriginal",
                // An older volume picture, one not filled, one taken down, one not uploaded (spec 11.1).
                story(""","pictureKey":"stories/main-volume/vol-4"""") to "unknownPicture /entries/0/pictureKey",
                story(""","pictureKey":"stories/main-chapter/kr-p2-vol2-test-c2"""") to
                    "unknownPicture /entries/0/pictureKey",
                story(""","pictureKey":"stories/main-chapter/kr-p2-vol2-test-c3"""") to
                    "unknownPicture /entries/0/pictureKey",
                story(""","pictureKey":"stories/main-chapter/kr-p2-vol2-test-c9"""") to
                    "unknownPicture /entries/0/pictureKey",
                story(""","half":"middle"""") to "invalidValue /entries/0/half",
            )
        val partZero = story("").replace(""""part":2""", """"part":0""")
        for ((entry, expected) in cases + (partZero to "numberOutOfRange /entries/0/part")) {
            assertEquals(listOf(expected), refusals(preview(draft(KR_URL, entries = listOf(entry)))), entry)
        }

        val full =
            ""","half":"first","chapterTitle":"가짜 제목","volumeOriginal":"仮編",""" +
                """"chapterTitleOriginal":"仮の題","pictureKey":"stories/main-chapter/kr-p2-vol2-test-c1-first""""
        save(draft(KR_URL, entries = listOf(story(full)))).andExpect { status { isOk() } }
        val saved = body(mockMvc.get(SCHEDULE) { with(admin()) }.andReturn().response)["notices"][0]["entries"][0]
        assertEquals(
            listOf(
                "2",
                "Vol.2 가짜 편",
                "1",
                "first",
                "가짜 제목",
                "仮編",
                "仮の題",
                "stories/main-chapter/kr-p2-vol2-test-c1-first",
            ),
            listOf(
                "part",
                "volume",
                "chapter",
                "half",
                "chapterTitle",
                "volumeOriginal",
                "chapterTitleOriginal",
                "pictureKey",
            ).map { saved[it].asString() },
        )

        // The admin form's list: the uploaded chapter key art only, by name.
        val pictures = body(mockMvc.get("$SCHEDULE/main-story-pictures") { with(admin()) }.andReturn().response)
        assertEquals(
            listOf(
                "stories/main-chapter/kr-p2-vol2-test-c1-first" to
                    "/images/stories/main-chapter/kr-p2-vol2-test-c1-first-0123456789ab.webp",
            ),
            pictures.items().map { it["key"].asString() to it["url"].asString() },
        )
    }

    @Test
    fun `a Japan notice takes the Japan address and only the kinds SchaleDB has no Japan date for`() {
        val jpEntries =
            listOf(
                TOTAL_ASSAULT,
                """{"kind":"main_story","startsAt":"$START","part":2,"endsAt":null,"volume":"Vol.9","chapter":2}""",
                PICKUP_ALONE,
            )
        assertEquals(
            listOf("invalidSourceUrl /sourceUrl", "kindNotForRegion /entries/0/kind"),
            refusals(save(draft(KR_URL, region = "\"jp\"", entries = jpEntries))),
        )
        assertEquals(
            listOf("invalidSourceUrl /sourceUrl"),
            refusals(save(draft(JP_URL, entries = listOf(TOTAL_ASSAULT)))),
        )
        save(draft(JP_URL, region = "\"jp\"", entries = jpEntries.drop(1))).andExpect { status { isOk() } }
        assertEquals(2, dsl.fetchCount(SCHEDULE_ENTRIES, SCHEDULE_ENTRIES.REGION.eq("jp")))
    }

    /** Main story plan 3 "Unofficial dates": a Japanese date no official notice gives. */
    @Test
    fun `a Japan draft of main story chapters only may name a Namu Wiki page`() {
        val chapter = """{"kind":"main_story","startsAt":"$START","part":1,"volume":"Vol.9","chapter":2}"""
        val event = """{"kind":"event","startsAt":"$START","endsAt":"$END","eventId":null,"runType":"first"}"""
        // With an event, another kind, in Korea, or another wiki address: refused as before.
        assertEquals(
            listOf("invalidSourceUrl /sourceUrl", "kindNotForRegion /entries/1/kind"),
            refusals(save(draft(WIKI_URL, region = "\"jp\"", entries = listOf(chapter, event)))),
        )
        assertEquals(
            listOf("invalidSourceUrl /sourceUrl"),
            refusals(save(draft(WIKI_URL, region = "\"jp\"", entries = listOf(chapter, PICKUP_ALONE)))),
        )
        assertEquals(listOf("invalidSourceUrl /sourceUrl"), refusals(save(draft(WIKI_URL, entries = listOf(chapter)))))
        // Also as long or with spaces as the official addresses may not be: over 500, a space, a tab.
        val wikiRefused =
            listOf(
                "https://namu.wiki/jump/x",
                "https://en.namu.wiki/w/x",
                "http://namu.wiki/w/x",
                WIKI_URL + "a".repeat(501 - WIKI_URL.length),
                "$WIKI_URL a",
                "$WIKI_URL\\ta",
            )
        for (url in wikiRefused) {
            assertEquals(
                listOf("invalidSourceUrl /sourceUrl"),
                refusals(save(draft(url, region = "\"jp\"", entries = listOf(chapter)))),
            )
        }
        assertEquals(0, dsl.fetchCount(SCHEDULE_ENTRIES))

        save(draft(WIKI_URL, region = "\"jp\"", entries = listOf(chapter))).andExpect { status { isOk() } }
        assertEquals(1, dsl.fetchCount(SCHEDULE_ENTRIES, SCHEDULE_ENTRIES.SOURCE_URL.eq(WIKI_URL)))
    }

    /** Main story plan 3: a prologue is the volume 「프롤로그」 with chapter 0. */
    @Test
    fun `a prologue is saved as chapter 0, and chapter 0 goes with 프롤로그 only`() {
        fun chapter(
            n: Int,
            volume: String = "프롤로그",
        ) = """{"kind":"main_story","startsAt":"$START","part":2,"volume":"$volume","chapter":$n}"""
        // Below 0, a prologue with a number, or chapter 0 of another volume (a typo would lose the number).
        for (entry in listOf(chapter(-1), chapter(1), chapter(0, "Vol.9"))) {
            assertEquals(
                listOf("numberOutOfRange /entries/0/chapter"),
                refusals(save(draft(KR_URL, entries = listOf(entry)))),
            )
        }
        save(draft(KR_URL, entries = listOf(chapter(0)))).andExpect { status { isOk() } }
        val saved =
            dsl
                .select(SCHEDULE_ENTRIES.DETAILS)
                .from(SCHEDULE_ENTRIES)
                .fetchSingle()
                .value1()!!
        assertEquals(json.readTree("""{"part":2,"volume":"프롤로그","chapter":0}"""), json.readTree(saved.data()))
    }

    @Test
    fun `a recorded drill or raid must match its record, and takes its attack type, boss name and key`() {
        insertObservation(
            "time_attack",
            "7",
            """{"timeAttackId":7,"dungeonType":"escort","terrain":"street","armorTypes":["heavy"],""" +
                """"attackType":"normal"}""",
        )
        insertObservation(
            "multi_floor_raid",
            "3",
            """{"multiFloorRaidId":3,"terrain":"outdoor","armorTypes":["special"],"bossName":"층보스",""" +
                """"bossKey":"fake","attackType":"pierce"}""",
        )
        val timeAttack = { terrain: String ->
            """{"kind":"time_attack","startsAt":"$START","endsAt":"$END","timeAttackId":7,""" +
                """"dungeonType":"escort","terrain":"$terrain","armorTypes":["heavy"]}"""
        }
        val raid =
            """{"kind":"multi_floor_raid","startsAt":"$START","endsAt":"$END","multiFloorRaidId":3,""" +
                """"terrain":"outdoor","armorTypes":["special"]}"""
        assertEquals(
            listOf("detailsMismatch /entries/0/timeAttackId"),
            refusals(preview(draft(KR_URL, entries = listOf(timeAttack("indoor"), raid)))),
        )
        val answer =
            body(
                save(draft(KR_URL, entries = listOf(timeAttack("street"), raid)))
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            )
        assertEquals("층보스", answer["names"]["multiFloorRaids"][0]["bossName"].asString())

        fun stored(kind: ScheduleKind) =
            ScheduleJson.read(
                kind,
                dsl
                    .select(SCHEDULE_ENTRIES.DETAILS)
                    .from(SCHEDULE_ENTRIES)
                    .where(SCHEDULE_ENTRIES.KIND.eq(kind.code))
                    .fetchOne()!!
                    .value1()!!
                    .data(),
            )
        val details = stored(ScheduleKind.MULTI_FLOOR_RAID) as MultiFloorRaidDetails
        assertEquals("층보스", details.bossName)
        assertEquals("fake", details.bossKey)
        assertEquals(BossAttackType.PIERCE, details.attackType)
        assertEquals(BossAttackType.NORMAL, (stored(ScheduleKind.TIME_ATTACK) as TimeAttackDetails).attackType)
    }

    @Test
    fun `a stored row of a kind this app does not know is skipped and counted`() {
        save(draft(KR_URL, entries = listOf(TOTAL_ASSAULT)))
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values (?, date '2026-01-01', 'kr', 'future_kind', " +
                "now(), null, false, cast('{}' as jsonb), now())",
            KR_URL,
        )
        mockMvc.get(SCHEDULE) { with(admin()) }.andExpect {
            status { isOk() }
            jsonPath("$.notices[0].entries.length()") { value(1) }
            jsonPath("$.unreadable") { value(1) }
        }
    }

    @Test
    fun `only the admin may use it, and writes need the CSRF token`() {
        val memberId = insertMember("schedule-member")
        val member = user(memberId.toString()).roles(SecurityConfig.MEMBER)
        mockMvc.get(SCHEDULE) { with(member) }.andExpect { problem(403, SecurityProblems.FORBIDDEN) }
        mockMvc.get(BASELINES).andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .put(SCHEDULE) {
                with(admin())
                contentType = MediaType.APPLICATION_JSON
                content = KR_DRAFT
            }.andExpect { problem(403, SecurityProblems.CSRF) }
        assertEquals(0, dsl.fetchCount(SCHEDULE_ENTRIES))
    }

    @Test
    fun `the Japan base dates are checked against the record and the backfilled entries`() {
        // No record yet.
        assertEquals(
            listOf("noRecords /pickup"),
            refusals(putBaselines(null, null, "\"2026-01-01\""), "baselinesRejected"),
        )
        // The first Japan record: 2026-03-10 09:30 in Korea (00:30 UTC).
        insertObservation("pickup", "10001", """{"studentIds":[10001],"runType":"first"}""", "2026-03-10T00:30:00Z")
        save(
            draft(
                JP_URL,
                region = "\"jp\"",
                entries =
                    listOf(
                        """{"kind":"pickup","startsAt":"2026-02-01T11:00+09:00","endsAt":"2026-02-08T10:59+09:00",""" +
                            """"studentIds":[20001],"runType":"rerun"}""",
                    ),
            ),
        ).andExpect { status { isOk() } }

        val before = body(mockMvc.get(BASELINES) { with(admin()) }.andReturn().response)
        assertEquals("2026-03-10", before["firstRecordedDay"].asString())
        assertEquals(
            listOf("time_attack", "multi_floor_raid", "pickup"),
            before["kinds"].items().map { it["kind"].asString() },
        )
        assertEquals(1, before["kinds"][2]["backfilledCount"].asInt())
        assertTrue(before["kinds"][2]["jpBackfillFrom"].isNull)

        assertEquals(
            listOf(
                "noBackfilledEntries /timeAttack",
                "notBeforeFirstRecordedDay /multiFloorRaid",
                "invalidDate /pickup",
            ),
            refusals(putBaselines("\"2026-01-01\"", "\"2026-03-10\"", "\"2026/01/01\""), "baselinesRejected"),
        )
        // After the entry's day there is none between the date and the first day.
        assertEquals(
            listOf("noBackfilledEntries /pickup"),
            refusals(putBaselines(null, null, "\"2026-02-02\""), "baselinesRejected"),
        )
        assertEquals(
            listOf("invalidValue /pickup"),
            refusals(putBaselines(null, null, "20260101"), "baselinesRejected"),
        )

        putBaselines(null, null, "\"2026-02-01\"").andExpect {
            status { isOk() }
            jsonPath("$.kinds[2].jpBackfillFrom") { value("2026-02-01") }
            jsonPath("$.kinds[2].ignored") { value(false) }
        }
        assertEquals(
            LocalDate.of(2026, 2, 1),
            dsl
                .select(FORECAST_BASELINES.JP_BACKFILL_FROM)
                .from(FORECAST_BASELINES)
                .fetchOne()!!
                .value1(),
        )

        // The backfilled notice is deleted: the date stays, shown as ignored, and saving the other
        // kinds does not check it again.
        mockMvc
            .delete(SCHEDULE) {
                with(admin())
                with(mockMvc.withCsrf())
                param("sourceUrl", JP_URL)
            }.andExpect { status { isNoContent() } }
        putBaselines(null, null, "\"2026-02-01\"").andExpect {
            status { isOk() }
            jsonPath("$.kinds[2].ignored") { value(true) }
            jsonPath("$.kinds[2].backfilledCount") { value(0) }
        }

        // Null clears it.
        putBaselines(null, null, "null").andExpect {
            status { isOk() }
            jsonPath("$.kinds[2].ignored") { value(false) }
        }
        assertNull(
            dsl
                .select(FORECAST_BASELINES.JP_BACKFILL_FROM)
                .from(FORECAST_BASELINES)
                .fetchOne()!!
                .value1(),
        )
    }

    private fun putBaselines(
        timeAttack: String?,
        multiFloorRaid: String?,
        pickup: String?,
    ): ResultActionsDsl =
        send(
            "PUT",
            BASELINES,
            """{"timeAttack":${timeAttack ?: "null"},"multiFloorRaid":${multiFloorRaid ?: "null"},""" +
                """"pickup":${pickup ?: "null"}}""",
        )

    private fun insertEvent(
        id: Int,
        name: String,
    ) {
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, name, created_at, updated_at) " +
                "values (?, 'first', timestamptz '2025-09-01T02:00:00Z', timestamptz '2025-09-15T02:00:00Z', ?, " +
                "now(), now())",
            id,
            name,
        )
    }

    private fun insertObservation(
        kind: String,
        sourceId: String,
        details: String,
        observedAt: String = "2026-03-10T00:30:00Z",
    ) {
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values ('jp', ?, ?, timestamptz '2026-03-09T02:00:00Z', timestamptz '2026-03-16T02:00:00Z', " +
                "cast(? as jsonb), cast(? as timestamptz))",
            kind,
            sourceId,
            details,
            observedAt,
        )
    }

    private companion object {
        const val SCHEDULE = "/api/v1/admin/schedule"
        const val PREVIEW = "/api/v1/admin/schedule/preview"
        const val BASELINES = "/api/v1/admin/schedule/baselines"
        const val KR_URL = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1"
        const val KR_URL_2 = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2"
        const val JP_URL = "https://bluearchive.jp/news/newsJump/1"
        const val WIKI_URL = "https://namu.wiki/w/test"
        const val START = "2026-01-02T15:00+09:00"
        const val END = "2026-01-16T10:59+09:00"

        val TOTAL_ASSAULT =
            """{"kind":"total_assault","startsAt":"2026-01-09T11:00+09:00","endsAt":"2026-01-16T03:59+09:00",""" +
                """"bossKey":"alpha","terrain":"outdoor"}"""

        val PICKUP_ALONE =
            """{"kind":"pickup","startsAt":"$START","endsAt":"$END","studentIds":[20001],"runType":"rerun"}"""

        fun draft(
            url: String,
            noticeDate: String = "2026-01-01",
            region: String? = null,
            entries: List<String>,
        ): String =
            """{"sourceUrl":"$url","noticeDate":"$noticeDate",""" +
                (region?.let { """"region":$it,""" } ?: "") +
                """"entries":[${entries.joinToString(",")}]}"""

        /** The input format's example, with this test's students, boss and event. */
        val KR_DRAFT =
            draft(
                KR_URL,
                entries =
                    listOf(
                        """{"kind":"grand_assault","startsAt":"2026-01-09T11:00+09:00",""" +
                            """"endsAt":"2026-01-16T03:59+09:00","bossKey":"alpha","terrain":"street",""" +
                            """"armorTypes":["heavy","light"]}""",
                        """{"kind":"event","startsAt":"$START","endsAt":"$END","afterMaintenance":true,""" +
                            """"eventId":844,"runType":"first"}""",
                        """{"kind":"pickup","startsAt":"2026-01-02T15:00:00+09:00","endsAt":"$END",""" +
                            """"afterMaintenance":true,"studentIds":[10001],"runType":"first","eventBound":true}""",
                        """{"kind":"main_story","startsAt":"2026-01-02T15:00+09:00","endsAt":null,""" +
                            """"afterMaintenance":true,"part":2,"volume":"Vol.9","chapter":1}""",
                        """{"kind":"other","startsAt":"$START","endsAt":"$END","label":"출석 이벤트"}""",
                    ),
            )
    }
}
