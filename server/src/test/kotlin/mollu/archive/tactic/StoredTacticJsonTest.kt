package mollu.archive.tactic

import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import mollu.archive.tactic.document.Timing
import org.junit.jupiter.api.Test
import tools.jackson.core.JacksonException
import tools.jackson.core.exc.StreamConstraintsException
import tools.jackson.databind.DatabindException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.exc.InvalidFormatException
import tools.jackson.databind.exc.InvalidTypeIdException
import tools.jackson.databind.exc.UnrecognizedPropertyException
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The masked schema path and the sanitized exception of [StoredTacticJson], without a database. */
class StoredTacticJsonTest {
    @Test
    fun `indexes and nested schema names are kept, an unknown name is masked`() {
        val error = refusal(document(step = card(""","secretName":"secret value"""")))

        assertTrue(error is UnrecognizedPropertyException)
        assertEquals("parties[0].steps[1].*", StoredTacticJson.schemaPath(error))
        assertEquals(
            "Unreadable x: UnrecognizedPropertyException at parties[0].steps[1].*",
            StoredTacticJson.unreadable("x", error).message,
        )
    }

    @Test
    fun `an unknown name at the top is masked as the whole path`() {
        val error = refusal("""{"schemaVersion":2,"parties":[],"secretName":1}""")

        assertEquals("*", StoredTacticJson.schemaPath(error))
    }

    @Test
    fun `a wrong value names the schema property it is in, never the value`() {
        val error = refusal(document(member = """{"slot":"secret-slot","studentId":10001,"assist":false}"""))

        assertTrue(error is InvalidFormatException, error.javaClass.name)
        assertEquals("parties[0].members[0].slot", StoredTacticJson.schemaPath(error))
    }

    @Test
    fun `an unknown kind ends at the step`() {
        val error = refusal(document(step = """{"kind":"secret-kind","id":"s2"}"""))

        assertTrue(error is InvalidTypeIdException, error.javaClass.name)
        assertEquals("parties[0].steps[1]", StoredTacticJson.schemaPath(error))
    }

    @Test
    fun `a parser limit with no place is the root`() {
        val error = assertFailsWith<JacksonException> { TacticJson.mapper.readTree("[".repeat(40) + "]".repeat(40)) }

        assertTrue(error is StreamConstraintsException, error.javaClass.name)
        assertEquals(
            "Unreadable x: StreamConstraintsException at ${StoredTacticJson.ROOT}",
            StoredTacticJson.unreadable("x", error).message,
        )
    }

    @Test
    fun `names outside the document classes are masked, such as a tree's or a map's keys`() {
        val error = DatabindException.from(null as tools.jackson.core.JsonParser?, "secret message")
        error.prependPath(mapOf("secretKey" to 1), "secretKey")
        error.prependPath(TacticJson.mapper.createObjectNode(), "otherKey")
        error.prependPath(listOf<Any>(), 3)
        error.prependPath(Step.Card::class.java, "blocks")
        error.prependPath(Step.Card("s1", Timing.None, emptyList(), null, null), "memo")

        assertEquals("memo.blocks[3].*.*", StoredTacticJson.schemaPath(error))
    }

    @Test
    fun `the schema names are the declared properties and the type property`() {
        assertTrue(StoredTacticJson.isSchemaName(Step.Card::class.java, "memo"))
        assertTrue(StoredTacticJson.isSchemaName(Step.Card::class.java, "kind"))
        assertTrue(StoredTacticJson.isSchemaName(TacticDocument::class.java, "parties"))
        assertFalse(StoredTacticJson.isSchemaName(Step.Card::class.java, "label"))
        assertFalse(StoredTacticJson.isSchemaName(TacticDocument::class.java, "kind"))
        // A static field (a data object's INSTANCE, a companion) is not a property.
        assertFalse(
            StoredTacticJson.isSchemaName(Timing.None::class.java, "INSTANCE"),
        )
        assertFalse(StoredTacticJson.isSchemaName(JsonNode::class.java, "memo"))
        assertFalse(StoredTacticJson.isSchemaName(null, "memo"))
    }

    @Test
    fun `the exception of an unreadable document has the tactic, the kind and the path, and no cause`() {
        val error =
            assertFailsWith<UnreadableStoredJsonException> {
                StoredTacticJson.readDocument(document(step = card(""","secretName":"secret value"""")), "tactic-1")
            }

        assertEquals(
            "Unreadable document of tactic tactic-1: UnrecognizedPropertyException at parties[0].steps[1].*",
            error.message,
        )
        assertEquals(UnrecognizedPropertyException::class.java, error.kind)
        assertNull(error.cause)
        assertFalse("secret" in error.stackTraceToString())
    }

    @Test
    fun `naming the tactic keeps the kind and the path and adds no cause`() {
        val stored = StoredTacticJson.unreadable("stored TacticDocument", refusal(document(step = card(""","x":1"""))))

        val named = stored.ofTactic("tactic-2")

        assertEquals(
            "Unreadable stored TacticDocument of tactic tactic-2: UnrecognizedPropertyException at parties[0].steps[1].*",
            named.message,
        )
        assertEquals(stored.kind, named.kind)
        assertEquals(stored.path, named.path)
        assertNull(stored.cause)
        assertNull(named.cause)
    }

    private fun refusal(json: String): JacksonException =
        assertFailsWith<JacksonException> { TacticJson.mapper.readValue(json, TacticDocument::class.java) }

    /** One party with [member] (none if null) and a divider followed by [step]. */
    private fun document(
        member: String? = null,
        step: String = card(""),
    ): String =
        """{"schemaVersion":2,"parties":[{"members":[${member.orEmpty()}],"startSkills":[],"steps":[""" +
            """{"kind":"divider","id":"s1","label":"시작"},$step]}]}"""

    private fun card(extra: String): String =
        """{"kind":"card","id":"s2","timing":{"type":"none"},"blocks":[],"memo":"secret memo"$extra}"""
}
