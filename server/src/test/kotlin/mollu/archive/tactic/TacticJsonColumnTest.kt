package mollu.archive.tactic

import jakarta.persistence.EntityManager
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.tactic.document.Block
import mollu.archive.tactic.document.CURRENT_SCHEMA_VERSION
import mollu.archive.tactic.document.HpUnit
import mollu.archive.tactic.document.Member
import mollu.archive.tactic.document.MemberSpec
import mollu.archive.tactic.document.Party
import mollu.archive.tactic.document.Potential
import mollu.archive.tactic.document.SkillLevels
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.StartHp
import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import mollu.archive.tactic.document.Target
import mollu.archive.tactic.document.Timing
import org.jooq.JSON
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import tools.jackson.core.JacksonException
import tools.jackson.core.exc.StreamConstraintsException
import tools.jackson.databind.DatabindException
import tools.jackson.databind.JsonNode
import java.math.BigDecimal
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * The jsonb columns through JPA (plan step 6, section 9, test 5; section 4 "숫자와 jsonb"). No
 * service and no controller: the repository and the entity manager only. Each check reads the row
 * back from PostgreSQL (a new transaction, or after `EntityManager.clear()`), never from the
 * persistence context.
 */
class TacticJsonColumnTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @Autowired
    lateinit var entityManager: EntityManager

    @Autowired
    lateinit var transactionManager: PlatformTransactionManager

    @Autowired
    lateinit var validator: TacticValidator

    private var author: Long = 0

    @BeforeEach
    fun insertAuthor() {
        author = insertMember("json-column-author")
    }

    @Test
    fun `a stored document the strict mapper refuses does not read back`() {
        // Hibernate's own mapper (Jackson 2 defaults) would cut 10001.5 down to 10001 and read it.
        val id = insertRow(document(member = """{"slot":"striker1","studentId":10001.5,"assist":false}"""))
        val control = insertRow(document(member = """{"slot":"striker1","studentId":10001,"assist":false}"""))

        val read = inTransaction { tactics.findById(control).get() }
        assertEquals(
            10001,
            read.document.parties[0]
                .members[0]
                .studentId,
        )
        val error = assertFails { inTransaction { tactics.findById(id).get() } }
        assertTrue(
            DatabindException::class.java.isAssignableFrom(refusal(error).kind),
            "Not refused by Jackson: $error",
        )
    }

    @Test
    fun `a new tactic is stored with revision 0 and its codes`() {
        val id = inTransaction { tactics.saveAndFlush(newTactic(author)).id!! }

        val row = dsl.selectFrom(TACTICS).where(TACTICS.ID.eq(id)).fetchSingle()
        assertEquals(0L, row.revision)
        assertEquals(Content.TOTAL_ASSAULT.code, row.content)
        assertEquals(Difficulty.INSANE.code, row.difficulty)
        assertEquals(Visibility.PRIVATE.code, row.visibility)
        assertEquals("""{"parties": [], "schemaVersion": 1}""", row.document!!.data())
    }

    @Test
    fun `the stored document leaves out its null items`() {
        val empty =
            TacticDocument(
                CURRENT_SCHEMA_VERSION,
                listOf(
                    Party(
                        name = null,
                        members =
                            listOf(
                                Member(Slot.STRIKER1, TacticTestData.STRIKER_10001, false, null),
                                Member(
                                    Slot.SPECIAL1,
                                    TacticTestData.SPECIAL_20001,
                                    true,
                                    MemberSpec(
                                        null,
                                        null,
                                        null,
                                        null,
                                        SkillLevels(null, null, null, null),
                                        null,
                                        null,
                                        null,
                                        Potential(null, null, null),
                                    ),
                                ),
                            ),
                        startSkills = emptyList(),
                        startHp = null,
                        steps =
                            listOf(
                                TacticSamples.card(
                                    "s1",
                                    blocks = listOf(TacticSamples.ex("b1", variant = null, target = null)),
                                    memo = null,
                                ),
                            ),
                    ),
                ),
            )
        val id = inTransaction { tactics.saveAndFlush(newTactic(author, empty)).id!! }

        val stored = TacticJson.mapper.readTree(storedText("document", id))
        assertEquals(emptyList<String>(), nullPaths(stored, ""))
        assertEquals("{}", stored["parties"][0]["members"][1]["spec"]["skills"].toString())
    }

    /** Spec 6.3 "사본 블록": a copy block goes through the jsonb column and reads back the same. */
    @Test
    fun `a copy block reads back from the jsonb column`() {
        val blocks =
            listOf(
                Block.Copy("b1", TacticTestData.STRIKER_10001, Target.Boss),
                Block.Copy("b2", TacticTestData.SPECIAL_20001, null),
            )
        val document =
            TacticSamples.document(
                listOf(TacticSamples.party(steps = listOf(TacticSamples.card("s1", blocks = blocks)))),
            )

        val read = saveAndReload(newTactic(author, document))

        assertEquals(blocks, (read.document.parties[0].steps[0] as Step.Card).blocks)
        assertTrue(storedText("document", read.id!!).contains(""""type": "copy""""))
    }

    @Test
    fun `a decimal keeps its scale through the jsonb column`() {
        // Recorded for spec 6.3: jsonb keeps numeric's scale, so 6.50 reads back as 6.50, not 6.5.
        val document = TacticSamples.document(listOf(TacticSamples.party(steps = listOf(costCard("6.50")))))

        val read = saveAndReload(newTactic(author, document))

        val cost = ((read.document.parties[0].steps[0] as Step.Card).timing as Timing.Cost).value
        assertEquals(BigDecimal("6.50"), cost)
        assertEquals(2, cost.scale())
        assertTrue(storedText("document", read.id!!).contains("\"value\": 6.50"))
    }

    @Test
    fun `a draft keeps unknown keys and wrong values as the same tree`() {
        // No exponent here: jsonb would give 1e31 back as an integer node, not the double it was.
        val draft =
            TacticJson.mapper.readTree(
                """
                {"tactic":{"title":"덜 쓴 제목","document":{"parties":[{"members":[{"slot":"striker9"}]}]}},
                 "unknown":[1,2.5,"x",null,true,{"nested":{}},[]],"z":"줄\n바꿈"}
                """.trimIndent(),
            )

        val read = saveAndReload(newTactic(author).withDraft(draft))

        assertEquals(draft, read.draft)
    }

    @Test
    fun `a stored exponent comes back written out and too long to read`() {
        // The reason the validator limits decimals (plan section 4 "숫자와 jsonb"): jsonb writes
        // 1e40 as 41 digits, past the parser's 32-character number limit.
        val card = """{"kind":"card","id":"s1","timing":{"type":"cost","value":1e40},"blocks":[]}"""
        val id = insertRow(document(step = card))

        assertTrue(storedText("document", id).contains("1" + "0".repeat(40)))
        val error = assertFails { inTransaction { tactics.findById(id).get() } }
        assertEquals(StreamConstraintsException::class.java, refusal(error).kind, "Not the number limit: $error")
    }

    @Test
    fun `the largest numbers the checks accept read back`() {
        val startHp = BigDecimal("9999999999999999.999")
        assertEquals(TacticLimits.DECIMAL_PLAIN_LENGTH, startHp.toPlainString().length)
        val document =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        steps = listOf(costCard("10.000")),
                        startHp = StartHp(startHp, HpUnit.MAN),
                    ),
                ),
            )
        val draft = TacticJson.mapper.readTree("""{"x":1e31}""")
        assertEquals(
            emptyList<TacticError>(),
            validator.validateSave(TacticSamples.content(document = document), Visibility.PRIVATE).errors,
        )
        assertEquals(emptyList<TacticError>(), TacticDraftCheck.errors(draft))

        val read = saveAndReload(newTactic(author, document).withDraft(draft))

        val cost = ((read.document.parties[0].steps[0] as Step.Card).timing as Timing.Cost).value
        assertEquals(BigDecimal("10.000"), cost)
        assertEquals(
            startHp,
            read.document.parties[0]
                .startHp!!
                .value,
        )
        assertEquals(0, BigDecimal("1e31").compareTo(read.draft!!["x"].decimalValue()))
    }

    @Test
    fun `storedLength is the length of the text jsonb gives back, in UTF-16 units`() {
        val draft =
            TacticJson.mapper.readTree(
                """
                {"numbers":[1e31,1e-29,6.50,-0.5,12,0],
                 "nested":{"a":{"b":[[],{},[1,[2]]]}},
                 "text":"줄\n바꿈 \"따옴표\" \\ \u0007 \t",
                 "emoji":"👍","":"","yes":true,"no":false,"nothing":null}
                """.trimIndent(),
            )
        val id = inTransaction { tactics.saveAndFlush(newTactic(author).withDraft(draft)).id!! }

        val text = storedText("draft", id)

        assertEquals(TacticJson.storedLength(draft), text.length, text)
        assertTrue(text.contains("👍"), text)
    }

    @Test
    fun `the largest drafts the check accepts read back`() {
        // [0,0,…] gets the most spaces in jsonb; [1e31,…] the longest numbers (6 characters as the
        // mapper writes them, 32 as jsonb gives them back).
        listOf("0", "1e31").forEach { element ->
            val count = largestAcceptedCount(element)
            val draft = draftOf(element, count)
            val id = inTransaction { tactics.saveAndFlush(newTactic(author).withDraft(draft)).id!! }

            val read = inTransaction { tactics.findById(id).get() }

            assertEquals(count, read.draft!!["x"].size(), element)
            val text = storedText("draft", id)
            assertEquals(TacticJson.storedLength(draft), text.length, element)
            assertTrue(text.length <= TacticLimits.DRAFT_LENGTH, element)
        }
    }

    @Test
    fun `a save leaves the columns of other paths as they are`() {
        val original = inTransaction { tactics.saveAndFlush(newTactic(author)).id!! }
        val fork =
            newTactic(author).apply {
                forkedFromId = original
                isFork = true
            }
        val forkId = inTransaction { tactics.saveAndFlush(fork).id!! }
        val publicId = fork.publicId
        hide(publicId)
        setVisibility(publicId, Visibility.PUBLIC)

        inTransaction {
            val tactic = tactics.findById(forkId).get()
            tactic.title = "고친 제목"
            tactic.updatedAt = clock.now()
            tactics.saveAndFlush(tactic)
        }

        val row = dsl.selectFrom(TACTICS).where(TACTICS.ID.eq(forkId)).fetchSingle()
        assertEquals("고친 제목", row.title)
        assertEquals(1L, row.revision)
        assertNotNull(row.hiddenAt)
        assertEquals("테스트 숨김", row.hiddenReason)
        assertEquals(Visibility.PUBLIC.code, row.visibility)
        assertNotNull(row.publishedAt)
        assertEquals(original, row.forkedFromId)
        assertEquals(true, row.isFork)
    }

    // --- helpers ---

    /** The block's value is never null here; `execute` only says it may be. */
    private fun <T : Any> inTransaction(block: () -> T): T =
        TransactionTemplate(transactionManager).execute { block() }!!

    /** Saves, flushes, empties the persistence context and reads the row back in one transaction. */
    private fun saveAndReload(tactic: Tactic): Tactic =
        inTransaction {
            val id = tactics.saveAndFlush(tactic).id!!
            entityManager.clear()
            tactics.findById(id).get()
        }

    private fun Tactic.withDraft(value: JsonNode): Tactic =
        apply {
            draft = value
            draftSavedAt = clock.now()
        }

    private fun costCard(value: String): Step.Card =
        TacticSamples.card("s1", timing = TacticSamples.cost(value), blocks = listOf(TacticSamples.ex("b1")))

    /** A document of one party with [member] (none if null) and [step] (none if null), as JSON. */
    private fun document(
        member: String? = null,
        step: String? = null,
    ): String =
        """{"schemaVersion":1,"parties":[{"members":[${member.orEmpty()}],"startSkills":[],""" +
            """"steps":[${step.orEmpty()}]}]}"""

    /** A tactic row written in SQL with [documentJson], past the entity and its mapper. */
    private fun insertRow(documentJson: String): Long {
        val now = clock.now().atOffset(ZoneOffset.UTC)
        return dsl
            .insertInto(TACTICS)
            // public_id is varchar(22): keep it 22 characters however long the machine has been up.
            .set(TACTICS.PUBLIC_ID, "sql-row-${System.nanoTime().toString().takeLast(14).padStart(14, '0')}")
            .set(TACTICS.AUTHOR_ID, author)
            .set(TACTICS.TITLE, "")
            .set(TACTICS.DESCRIPTION, "")
            .set(TACTICS.BOSS_KEY, TacticTestData.ALPHA)
            .set(TACTICS.CONTENT, "total_assault")
            .set(TACTICS.TERRAIN, "outdoor")
            .set(TACTICS.ARMOR_TYPE, "heavy")
            .set(TACTICS.DIFFICULTY, "insane")
            .set(TACTICS.VISIBILITY, "private")
            .set(TACTICS.IS_FORK, false)
            .set(TACTICS.DOCUMENT, JSON.valueOf(documentJson))
            .set(TACTICS.DOCUMENT_SCHEMA_VERSION, 1)
            .set(TACTICS.REVISION, 0)
            .set(TACTICS.CREATED_AT, now)
            .set(TACTICS.UPDATED_AT, now)
            .returningResult(TACTICS.ID)
            .fetchSingle()
            .value1()!!
    }

    /** The column as PostgreSQL writes jsonb out, received as a Java String. */
    private fun storedText(
        column: String,
        id: Long,
    ): String = dsl.fetchValue("select $column::text from tactics where id = ?", id) as String

    private fun draftOf(
        element: String,
        count: Int,
    ): JsonNode = TacticJson.mapper.readTree("""{"x":[${List(count) { element }.joinToString(",")}]}""")

    /** The most elements [TacticDraftCheck] still accepts: one more is refused. */
    private fun largestAcceptedCount(element: String): Int {
        val plain = BigDecimal(element).toPlainString().length
        var refused = TacticLimits.DRAFT_LENGTH / (plain + 2) + 1
        check(TacticDraftCheck.errors(draftOf(element, refused)).isNotEmpty()) { "Upper bound accepted" }
        var accepted = 1
        while (refused - accepted > 1) {
            val middle = (accepted + refused) / 2
            if (TacticDraftCheck.errors(draftOf(element, middle)).isEmpty()) accepted = middle else refused = middle
        }
        assertFalse(TacticDraftCheck.errors(draftOf(element, accepted + 1)).isEmpty())
        return accepted
    }

    private fun nullPaths(
        node: JsonNode,
        path: String,
    ): List<String> =
        when {
            node.isNull -> listOf(path)
            node.isObject -> node.properties().flatMap { (key, value) -> nullPaths(value, "$path/$key") }
            node.isArray -> node.values().flatMapIndexed { index, value -> nullPaths(value, "$path/$index") }
            else -> emptyList()
        }

    private fun causes(error: Throwable): Sequence<Throwable> = generateSequence(error) { it.cause }

    /** Jackson refused the stored value, and only the sanitized exception says so: no Jackson cause. */
    private fun refusal(error: Throwable): UnreadableStoredJsonException {
        assertFalse(causes(error).any { it is JacksonException }, "Jackson's exception reached the caller: $error")
        return causes(error).filterIsInstance<UnreadableStoredJsonException>().single()
    }
}
