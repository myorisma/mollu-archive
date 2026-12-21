package mollu.archive.stats

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.PartySummaries
import mollu.archive.tactic.PartySummaryWriter
import mollu.archive.tactic.Tactic
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticRepository
import mollu.archive.tactic.TacticSamples
import mollu.archive.tactic.TacticTestData
import mollu.archive.tactic.Visibility
import mollu.archive.tactic.document.Member
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.TacticJson
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * `GET /stats/students/{id}`, the reverse lookup by student (Step 12 plan 3.2, test 7.1; spec 6.4),
 * and `GET /stats/students/{id}/partners` (plan A6.3, A6.4), on the plan's fixture: student S, its
 * other 폼 S′, bosses A and B, tactics T1 to T9 published in that order. Made-up data.
 */
class StudentStatsApiTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @Autowired
    lateinit var summaries: PartySummaryWriter

    private val json = JsonMapper.builder().build()

    private var author = 0L
    private var published = 0L
    private val t = mutableMapOf<String, String>()

    @BeforeEach
    fun fixture() {
        TacticTestData.insertForms(dsl)
        author = insertMember("stats-author")
        published = 0
        val a: (Tactic) -> Unit = {}
        val aTorment: (Tactic) -> Unit = { it.difficulty = Difficulty.TORMENT }
        val b: (Tactic) -> Unit = {
            it.bossKey = TacticTestData.BRAVO
            it.content = Content.GRAND_ASSAULT
            it.terrain = Terrain.STREET
            it.armorType = ArmorType.ELASTIC
            it.difficulty = Difficulty.EXTREME
        }
        t["T1"] = tactic(listOf(listOf(own(S), own(OTHER))), set = a)
        t["T2"] = tactic(listOf(listOf(own(S)), listOf(own(S), own(OTHER))), set = a)
        t["T3"] = tactic(listOf(listOf(own(OTHER), assist(S))), set = aTorment)
        t["T4"] = tactic(listOf(listOf(own(S))), set = b)
        t["T5"] = tactic(listOf(listOf(own(S_FORM))), set = b)
        t["T6"] = tactic(listOf(listOf(own(OTHER))), set = a)
        t["T7"] = tactic(listOf(listOf(own(S))), Visibility.PRIVATE, a)
        t["T8"] = tactic(listOf(listOf(own(S))), Visibility.LINK, a)
        t["T9"] = tactic(listOf(listOf(own(S))), set = a).also { hide(it) }
    }

    @Test
    fun `the fixture's rows, counts and assist-only counts are the hand-calculated ones, newest first`() {
        val stats = stats(S)

        assertEquals(S, stats["studentId"].intValue())
        assertEquals(4, stats["tacticCount"].intValue())
        assertEquals(1, stats["assistOnlyCount"].intValue())
        assertEquals(
            listOf(
                // T4, T5; T3; T1, T2, T6 (T7 to T9 are not public).
                Row(TacticTestData.BRAVO, "grand_assault", "street", "elastic", "extreme", 1, 0, at(4), 2),
                Row(TacticTestData.ALPHA, "total_assault", "outdoor", "heavy", "torment", 1, 1, at(3), 1),
                Row(TacticTestData.ALPHA, "total_assault", "outdoor", "heavy", "insane", 2, 0, at(2), 3),
            ),
            rows(stats),
        )

        val other = stats(S_FORM)
        assertEquals(1, other["tacticCount"].intValue())
        assertEquals(0, other["assistOnlyCount"].intValue())
        assertEquals(listOf("bravo"), rows(other).map { it.bossKey })
    }

    @Test
    fun `each row's count is the tactic list's total for its filters plus include, and so is the top one`() {
        for (id in listOf(S, S_FORM, OTHER)) {
            val stats = stats(id)
            for (row in rows(stats)) {
                val total =
                    listTotal(
                        "boss" to row.bossKey,
                        "content" to row.content,
                        "terrain" to row.terrain,
                        "armorType" to row.armorType,
                        "difficulty" to row.difficulty,
                        "include" to "$id",
                    )
                assertEquals(total, row.tacticCount, "$id $row")
                val publicTotal =
                    listTotal(
                        "boss" to row.bossKey,
                        "content" to row.content,
                        "terrain" to row.terrain,
                        "armorType" to row.armorType,
                        "difficulty" to row.difficulty,
                    )
                assertEquals(publicTotal, row.publicTacticCount, "$id $row")
            }
            assertEquals(listTotal("include" to "$id"), stats["tacticCount"].intValue(), "$id")
        }
    }

    @Test
    fun `a tactic made private drops out`() {
        setVisibility(t.getValue("T4"), Visibility.PRIVATE)

        val stats = stats(S)

        assertEquals(3, stats["tacticCount"].intValue())
        assertEquals(listOf("torment", "insane"), rows(stats).map { it.difficulty })
    }

    @Test
    fun `a draft change does not count until saved`() {
        val document = TacticSamples.document(listOf(TacticSamples.party(listOf(own(S)), emptyList(), emptyList())))
        val draft = """{"tactic":{"document":""" + TacticJson.mapper.writeValueAsString(document) + "}}"
        mockMvc
            .put("/api/v1/tactics/${t.getValue("T6")}/draft") {
                with(user(author.toString()).roles(SecurityConfig.MEMBER))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"revision":0,"draft":$draft}"""
            }.andExpect { status { isOk() } }

        assertEquals(4, stats(S)["tacticCount"].intValue())
    }

    @Test
    fun `a student without a tactic gets zero and no rows, and no-store`() {
        val response =
            mockMvc
                .get("/api/v1/stats/students/${TacticTestData.SPECIAL_20002}")
                .andExpect { status { isOk() } }
                .andReturn()
                .response
        val stats = json.readTree(response.getContentAsString(Charsets.UTF_8))

        assertEquals(0, stats["tacticCount"].intValue())
        assertEquals(0, stats["assistOnlyCount"].intValue())
        assertEquals(0, stats["rows"].size())
        assertTrue("no-store" in response.getHeader("Cache-Control").orEmpty(), response.getHeader("Cache-Control"))
    }

    @Test
    fun `a student that does not exist is 404 studentNotFound`() {
        mockMvc.get("/api/v1/stats/students/99999").andExpect { problem(404, "studentNotFound") }
    }

    @Test
    fun `the fixture's partners are the hand-calculated ones, and tactics not listed give none`() {
        // A partner only in tactics the public list does not show.
        val p = TacticTestData.STRIKER_10001
        tactic(listOf(listOf(own(S), own(p))), Visibility.PRIVATE) {}
        tactic(listOf(listOf(own(S), own(p))), Visibility.LINK) {}
        hide(tactic(listOf(listOf(own(S), own(p)))) {})

        // OTHER is in T1, T2 and T3 (as the 조력자 is S there).
        assertEquals(Partners(S, 4, listOf(OTHER to 3)), partners(S))
        assertEquals(Partners(S_FORM, 1, emptyList()), partners(S_FORM))
        // T1, T2, T3, T6.
        assertEquals(Partners(OTHER, 4, listOf(S to 3)), partners(OTHER))
    }

    @Test
    fun `partners come by shared tactics, then the newest shared one, then id, and each count is the list's`() {
        val p1 = TacticTestData.STRIKER_10001
        val p2 = TacticTestData.SPECIAL_20001
        val p3 = TacticTestData.SAME_NAME_TANKER
        val p4 = TacticTestData.SAME_NAME_DEALER
        tactic(listOf(listOf(own(S), own(p1), own(p2)))) {}
        // Both parties hold p2: the tactic counts once.
        tactic(listOf(listOf(own(S), own(p2), own(p4)), listOf(own(p2), assist(p3)))) {}

        val result = partners(S)

        assertEquals(listOf(OTHER to 3, p2 to 2, p3 to 1, p4 to 1, p1 to 1), result.partners)
        for ((partner, count) in result.partners) {
            assertEquals(listTotal("include" to "$S", "include" to "$partner"), count, "$partner")
        }
        assertEquals(listTotal("include" to "$S"), result.tacticCount)
    }

    @Test
    fun `only the first 8 partners come`() {
        val extra = listOf(30001, 30002)
        extra.forEach {
            dsl
                .insertInto(STUDENTS)
                .set(STUDENTS.ID, it)
                .set(STUDENTS.ORIGIN, "manual")
                .set(STUDENTS.NAME, "추가학생$it")
                .set(STUDENTS.ROLE, "striker")
                .set(STUDENTS.TACTIC_ROLE, "dealer")
                .set(STUDENTS.ATTACK_TYPE, "explosion")
                .set(STUDENTS.DEFENSE_TYPE, "light")
                .set(STUDENTS.RELEASED_JP, true)
                .set(STUDENTS.RELEASED_GLOBAL, true)
                .set(STUDENTS.HAS_UNIQUE_ITEM, false)
                .set(STUDENTS.CREATED_AT, BASE)
                .set(STUDENTS.UPDATED_AT, BASE)
                .execute()
        }
        val first =
            listOf(
                TacticTestData.STRIKER_10001,
                TacticTestData.SAME_NAME_TANKER,
                TacticTestData.SAME_NAME_DEALER,
                TacticTestData.SPECIAL_20001,
                TacticTestData.SPECIAL_20002,
            )
        val second = listOf(OTHER, S_FORM) + extra
        tactic(listOf((listOf(S) + first).map(::own), second.map(::own))) {}

        // OTHER leads with 4; the other eight share one tactic and come by id, the last one cut.
        val expected = listOf(OTHER to 4) + (first + S_FORM + extra).sorted().take(7).map { it to 1 }
        assertEquals(expected, partners(S).partners)
        assertEquals(30002, (first + S_FORM + extra).sorted().last())
    }

    @Test
    fun `partners of a student without a tactic are none, with no-store, and an unknown student is 404`() {
        val response =
            mockMvc
                .get("/api/v1/stats/students/${TacticTestData.SPECIAL_20002}/partners")
                .andExpect { status { isOk() } }
                .andReturn()
                .response
        val body = json.readTree(response.getContentAsString(Charsets.UTF_8))

        assertEquals(0, body["tacticCount"].intValue())
        assertEquals(0, body["partners"].size())
        assertTrue("no-store" in response.getHeader("Cache-Control").orEmpty(), response.getHeader("Cache-Control"))
        mockMvc.get("/api/v1/stats/students/99999/partners").andExpect { problem(404, "studentNotFound") }
    }

    // ---- helpers ----

    private data class Partners(
        val studentId: Int,
        val tacticCount: Int,
        val partners: List<Pair<Int, Int>>,
    )

    private fun partners(studentId: Int): Partners {
        val body =
            json.readTree(
                mockMvc
                    .get("/api/v1/stats/students/$studentId/partners")
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response
                    .getContentAsString(Charsets.UTF_8),
            )
        return Partners(
            body["studentId"].intValue(),
            body["tacticCount"].intValue(),
            body["partners"].values().map { it["studentId"].intValue() to it["tacticCount"].intValue() },
        )
    }

    private data class Row(
        val bossKey: String,
        val content: String,
        val terrain: String,
        val armorType: String,
        val difficulty: String,
        val tacticCount: Int,
        val assistOnlyCount: Int,
        val latestAt: String,
        val publicTacticCount: Int,
    )

    private fun rows(stats: JsonNode): List<Row> =
        stats["rows"].values().map {
            Row(
                it["bossKey"].stringValue(),
                it["content"].stringValue(),
                it["terrain"].stringValue(),
                it["armorType"].stringValue(),
                it["difficulty"].stringValue(),
                it["tacticCount"].intValue(),
                it["assistOnlyCount"].intValue(),
                it["latestAt"].stringValue(),
                it["publicTacticCount"].intValue(),
            )
        }

    /** The publish time of the [n]th tactic, as the API writes it. */
    private fun at(n: Int): String = BASE.plusMinutes(n.toLong()).toInstant().toString()

    private fun own(studentId: Int): Member = TacticSamples.member(Slot.STRIKER1, studentId, false, null)

    private fun assist(studentId: Int): Member = TacticSamples.member(Slot.STRIKER1, studentId, true, null)

    /** A tactic with its party summary; every one takes the next minute, as the plan's T1 … T9. */
    private fun tactic(
        parties: List<List<Member>>,
        visibility: Visibility = Visibility.PUBLIC,
        set: (Tactic) -> Unit,
    ): String {
        val document =
            TacticSamples.document(
                parties.map { members ->
                    TacticSamples.party(
                        members = members.mapIndexed { i, member -> member.copy(slot = Slot.entries[i]) },
                        startSkills = emptyList(),
                        steps = emptyList(),
                    )
                },
            )
        val row = newTactic(author, document)
        row.title = "제목"
        set(row)
        val saved = tactics.saveAndFlush(row)
        summaries.replace(saved.id!!, PartySummaries.from(document))
        if (visibility != Visibility.PRIVATE) setVisibility(saved.publicId, visibility)
        // Every tactic gets its minute, so T1 … T9 keep the plan's order whatever is public.
        val at = BASE.plusMinutes(++published)
        if (visibility == Visibility.PUBLIC) {
            dsl
                .update(TACTICS)
                .set(TACTICS.PUBLISHED_AT, at)
                .where(TACTICS.PUBLIC_ID.eq(saved.publicId))
                .execute()
        }
        return saved.publicId
    }

    private fun stats(studentId: Int): JsonNode =
        json.readTree(
            mockMvc
                .get("/api/v1/stats/students/$studentId")
                .andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )

    private fun listTotal(vararg parameters: Pair<String, String>): Int =
        json
            .readTree(
                mockMvc
                    .get("/api/v1/tactics") { parameters.forEach { (name, value) -> param(name, value) } }
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response
                    .getContentAsString(Charsets.UTF_8),
            )["totalCount"]
            .intValue()

    private companion object {
        val BASE: OffsetDateTime = OffsetDateTime.of(2026, 12, 18, 0, 0, 0, 0, ZoneOffset.UTC)

        /** S and S′: two 폼 of one student. */
        const val S = TacticTestData.FORM_TANKER
        const val S_FORM = TacticTestData.FORM_DEALER

        /** Anyone else. */
        const val OTHER = TacticTestData.STRIKER_9001
    }
}
