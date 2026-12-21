package mollu.archive.stats

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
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
 * on the plan's fixture: student S, its other 폼 S′, bosses A and B, tactics T1 to T9 published in
 * that order. Made-up data.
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
                Row(TacticTestData.BRAVO, "grand_assault", "street", "elastic", "extreme", 1, 0, at(4)),
                Row(TacticTestData.ALPHA, "total_assault", "outdoor", "heavy", "torment", 1, 1, at(3)),
                Row(TacticTestData.ALPHA, "total_assault", "outdoor", "heavy", "insane", 2, 0, at(2)),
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

    // ---- helpers ----

    private data class Row(
        val bossKey: String,
        val content: String,
        val terrain: String,
        val armorType: String,
        val difficulty: String,
        val tacticCount: Int,
        val assistOnlyCount: Int,
        val latestAt: String,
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
