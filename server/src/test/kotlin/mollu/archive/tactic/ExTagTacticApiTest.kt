package mollu.archive.tactic

import mollu.archive.jooq.tables.references.STUDENT_EX_TAGS
import mollu.archive.security.SecurityConfig
import mollu.archive.tactic.TacticTestData.EX_TAG_10001
import mollu.archive.tactic.TacticTestData.EX_TAG_10001_OFF
import mollu.archive.tactic.TacticTestData.EX_TAG_20001
import mollu.archive.tactic.TacticTestData.SAME_NAME_TANKER
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.Target
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.get
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/**
 * The EX step tags a tactic's `ex` blocks name (spec 6.2 "EX 단계 태그", 8): the read of one
 * tactic, the author's edit read and the public list carry them, switched-off ones included, and
 * only the ones the document (the list: its first card) names.
 */
class ExTagTacticApiTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @Autowired
    lateinit var summaries: PartySummaryWriter

    private val json = JsonMapper.builder().build()

    private var author = 0L

    @BeforeEach
    fun insertAuthor() {
        author = insertMember("ex-tag-author")
    }

    /** The first card names the enabled and the switched-off tag; a later card the third one. */
    private fun document(): TacticDocument =
        TacticSamples.document(
            listOf(
                TacticSamples.party(
                    members =
                        listOf(
                            TacticSamples.member(Slot.STRIKER1, STRIKER_10001),
                            TacticSamples.member(Slot.SPECIAL1, SPECIAL_20001),
                        ),
                    startSkills = emptyList(),
                    steps =
                        listOf(
                            TacticSamples.card(
                                "s1",
                                blocks =
                                    listOf(
                                        TacticSamples.ex("b1", STRIKER_10001, exTagId = EX_TAG_10001_OFF),
                                        TacticSamples.ex(
                                            "b2",
                                            STRIKER_10001,
                                            target = Target.Boss,
                                            exTagId = EX_TAG_10001,
                                        ),
                                        TacticSamples.ex("b3", STRIKER_10001),
                                    ),
                            ),
                            TacticSamples.card(
                                "s2",
                                blocks = listOf(TacticSamples.ex("b4", SPECIAL_20001, exTagId = EX_TAG_20001)),
                            ),
                        ),
                ),
            ),
        )

    private fun save(document: TacticDocument): String {
        val row = newTactic(author, document)
        row.title = "태그 택틱"
        val saved = tactics.saveAndFlush(row)
        summaries.replace(saved.id!!, PartySummaries.from(document))
        setVisibility(saved.publicId, Visibility.PUBLIC)
        return saved.publicId
    }

    @Test
    fun `the read of one tactic carries every tag its document names, switched-off ones included`() {
        val publicId = save(document())

        val read = get("/api/v1/tactics/$publicId")

        assertEquals(
            json.readTree(
                """
                [{"id":41,"name":"1충전","mark":"charge","number":1,"modeState":null,"order":41,"targetCount":1},
                 {"id":42,"name":"꺼진 태그","mark":"other","number":null,"modeState":null,"order":42,"targetCount":1},
                 {"id":43,"name":"모드 진입","mark":"mode","number":null,"modeState":"on","order":43,"targetCount":1}]
                """,
            ),
            read["exTags"],
        )
        // The document keeps the IDs as it was saved.
        val blocks = read["tactic"]["document"]["parties"][0]["steps"][0]["blocks"]
        assertEquals(listOf(42L, 41L), blocks.values().filter { it.has("exTagId") }.map { it["exTagId"].longValue() })
    }

    @Test
    fun `a second target's student comes with the read, and the tag says it takes two`() {
        dsl
            .update(STUDENT_EX_TAGS)
            .set(STUDENT_EX_TAGS.TARGET_COUNT, 2.toShort())
            .where(STUDENT_EX_TAGS.ID.eq(EX_TAG_10001))
            .execute()
        val two =
            TacticSamples.ex(
                "b1",
                STRIKER_10001,
                target = Target.Student(STRIKER_9001),
                exTagId = EX_TAG_10001,
                secondTarget = Target.Student(SAME_NAME_TANKER),
            )
        val document =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        members = listOf(TacticSamples.member(Slot.STRIKER1, STRIKER_10001)),
                        startSkills = emptyList(),
                        steps = listOf(TacticSamples.card("s1", blocks = listOf(two))),
                    ),
                ),
            )

        val read = get("/api/v1/tactics/${save(document)}")

        assertEquals(listOf(2), read["exTags"].values().map { it["targetCount"].intValue() })
        assertEquals(
            listOf(STRIKER_9001, STRIKER_10001, SAME_NAME_TANKER),
            read["students"].values().map { it["id"].intValue() },
        )
    }

    @Test
    fun `the author's edit read carries them too`() {
        val publicId = save(document())

        val edit = get("/api/v1/tactics/$publicId/edit", asAuthor = true)

        assertEquals(listOf(41L, 42L, 43L), ids(edit["exTags"]))
    }

    @Test
    fun `a list item carries no tags, as its card draws no blocks`() {
        val tagged = save(document())
        val plain =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        members = listOf(TacticSamples.member(Slot.STRIKER1, STRIKER_10001)),
                        startSkills = emptyList(),
                        steps =
                            listOf(
                                TacticSamples.card("s1", blocks = listOf(TacticSamples.ex("b1", STRIKER_10001))),
                            ),
                    ),
                ),
            )
        val untagged = save(plain)

        val items = get("/api/v1/tactics")["items"].values().associateBy { it["publicId"].stringValue() }

        // The list's card is the My tactics card from 2026-12-05 (spec 14 items 73, 74).
        assertEquals(setOf(tagged, untagged), items.keys)
        items.values.forEach { assertFalse(it.has("exTags"), it.toString()) }
    }

    // ---- helpers ----

    private fun ids(list: JsonNode): List<Long> = list.values().map { it["id"].longValue() }

    private fun get(
        path: String,
        asAuthor: Boolean = false,
    ): JsonNode =
        json.readTree(
            mockMvc
                .get(path) { if (asAuthor) with(user(author.toString()).roles(SecurityConfig.MEMBER)) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )
}
