package mollu.archive.tactic

import mollu.archive.jooq.tables.references.GIMMICKS
import mollu.archive.security.SecurityConfig
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.get
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.test.assertEquals

/**
 * Test 2 (plan step 8, section 7): the palette's two lists, `GET /bosses/{key}/gimmicks` and
 * `GET /gimmicks/common`. [TacticDbTest] empties the gimmicks first, V6's common blocks included
 * (V6MigrationTest looks at those), so the lists hold only the rows of [TacticTestData] and of
 * this class.
 */
class GimmickApiTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    private val json = JsonMapper.builder().build()

    private val at: OffsetDateTime = OffsetDateTime.of(2026, 1, 1, 0, 0, 0, 0, ZoneOffset.UTC)

    @BeforeEach
    fun insertMoreGimmicks() {
        // Common: a switched-off one with an arrow before 31 in order, and one that shares 31's
        // order (the ID decides). Alpha: one before 32 in order.
        insert(
            40,
            boss = null,
            order = 5,
            active = false,
            arrowBefore = true,
            playerAction = true,
            studentTarget = true,
        )
        insert(41, boss = null, order = TacticTestData.COMMON_GIMMICK.toInt(), active = true)
        insert(42, boss = TacticTestData.ALPHA, order = 1, active = true, category = "stack", arrowBefore = true)
    }

    @Test
    fun `the common blocks come in palette order, switched-off ones included`() {
        assertEquals(
            json.readTree(
                """
                {"gimmicks":[
                  {"id":40,"name":"기믹40","category":null,"playerAction":true,"displayOrder":5,
                   "active":false,"arrowBefore":true,"studentTarget":true},
                  {"id":31,"name":"기믹31","category":null,"playerAction":false,"displayOrder":31,
                   "active":true,"arrowBefore":false,"studentTarget":false},
                  {"id":41,"name":"기믹41","category":null,"playerAction":false,"displayOrder":31,
                   "active":true,"arrowBefore":false,"studentTarget":false},
                  {"id":34,"name":"기믹34","category":null,"playerAction":false,"displayOrder":34,
                   "active":true,"arrowBefore":false,"studentTarget":true}
                ]}
                """,
            ),
            get("/api/v1/gimmicks/common"),
        )
    }

    @Test
    fun `a boss's list holds its own gimmicks only, switched-off ones included`() {
        assertEquals(
            json.readTree(
                """
                {"gimmicks":[
                  {"id":42,"name":"기믹42","category":"stack","playerAction":false,"displayOrder":1,
                   "active":true,"arrowBefore":true,"studentTarget":false},
                  {"id":32,"name":"기믹32","category":"groggy_gauge","playerAction":true,"displayOrder":32,
                   "active":false,"arrowBefore":false,"studentTarget":false}
                ]}
                """,
            ),
            get("/api/v1/bosses/${TacticTestData.ALPHA}/gimmicks"),
        )
        assertEquals(listOf(33L), ids(get("/api/v1/bosses/${TacticTestData.BRAVO}/gimmicks")))
    }

    @Test
    fun `a boss without gimmicks has an empty list and an unknown boss is 404`() {
        dsl.deleteFrom(GIMMICKS).where(GIMMICKS.BOSS_KEY.eq(TacticTestData.BRAVO)).execute()
        assertEquals(emptyList(), ids(get("/api/v1/bosses/${TacticTestData.BRAVO}/gimmicks")))
        mockMvc.get("/api/v1/bosses/zulu/gimmicks").andExpect {
            status { isNotFound() }
            content { contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON) }
        }
    }

    @Test
    fun `visitors and members read both lists`() {
        for (path in listOf("/api/v1/gimmicks/common", "/api/v1/bosses/${TacticTestData.ALPHA}/gimmicks")) {
            mockMvc.get(path).andExpect { status { isOk() } }
            mockMvc.get(path) { with(user("1").roles(SecurityConfig.MEMBER)) }.andExpect { status { isOk() } }
        }
    }

    @Test
    fun `the read answer carries each gimmick's arrow`() {
        val document =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        steps =
                            listOf(
                                TacticSamples.card(
                                    "s1",
                                    blocks =
                                        listOf(
                                            TacticSamples.gimmick("b1", TacticTestData.COMMON_GIMMICK),
                                            TacticSamples.gimmick("b2", 40),
                                            TacticSamples.gimmick("b3", 42),
                                        ),
                                ),
                            ),
                    ),
                ),
            )
        val publicId = tactics.saveAndFlush(newTactic(insertMember("gimmick-author"), document)).publicId
        setVisibility(publicId, Visibility.LINK)

        val gimmicks = get("/api/v1/tactics/$publicId")["gimmicks"]
        assertEquals(
            mapOf(31L to false, 40L to true, 42L to true),
            gimmicks.values().associate { it["id"].longValue() to it["arrowBefore"].booleanValue() },
        )
        assertEquals(
            mapOf(31L to false, 40L to true, 42L to false),
            gimmicks.values().associate { it["id"].longValue() to it["studentTarget"].booleanValue() },
        )
    }

    // ---- helpers ----

    private fun get(path: String): JsonNode =
        json.readTree(
            mockMvc
                .get(path)
                .andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )

    private fun ids(list: JsonNode): List<Long> = list["gimmicks"].values().map { it["id"].longValue() }

    private fun insert(
        id: Long,
        boss: String?,
        order: Int,
        active: Boolean,
        arrowBefore: Boolean = false,
        playerAction: Boolean = false,
        category: String? = null,
        studentTarget: Boolean = false,
    ) {
        dsl
            .insertInto(GIMMICKS)
            .set(GIMMICKS.ID, id)
            .set(GIMMICKS.BOSS_KEY, boss)
            .set(GIMMICKS.NAME, "기믹$id")
            .set(GIMMICKS.CATEGORY, category)
            .set(GIMMICKS.PLAYER_ACTION, playerAction)
            .set(GIMMICKS.ARROW_BEFORE, arrowBefore)
            .set(GIMMICKS.STUDENT_TARGET, studentTarget)
            .set(GIMMICKS.DISPLAY_ORDER, order)
            .set(GIMMICKS.ACTIVE, active)
            .set(GIMMICKS.CREATED_AT, at)
            .set(GIMMICKS.UPDATED_AT, at)
            .execute()
    }
}
