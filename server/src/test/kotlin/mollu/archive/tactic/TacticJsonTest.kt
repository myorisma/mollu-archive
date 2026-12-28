package mollu.archive.tactic

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.AttackType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.tactic.document.Block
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
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.DynamicTest.dynamicTest
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestFactory
import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.core.exc.StreamReadException
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.JsonNode
import tools.jackson.databind.MapperFeature
import tools.jackson.databind.cfg.CoercionAction
import tools.jackson.databind.cfg.CoercionInputShape
import tools.jackson.databind.cfg.EnumFeature
import tools.jackson.databind.type.LogicalType
import java.math.BigDecimal
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

/**
 * Test 1 (plan step 6, section 9): the strict mapper and its error codes, without a database.
 * Each rejected input also checks the reason code and the JSON Pointer that
 * [TacticJsonErrors.errorOf] gives for it.
 */
class TacticJsonTest {
    private val mapper = TacticJson.mapper

    // ---- reading the spec 6.3 example ----

    @Test
    fun `the spec example becomes sealed types split by kind`() {
        val party = TacticExample.document().parties.single()

        assertEquals("1파티", party.name)
        assertEquals(
            Member(
                Slot.STRIKER1,
                10001,
                false,
                MemberSpec(null, 5, 3, null, SkillLevels(5, 10, null, null), null, null, null, null),
                null,
            ),
            party.members[0],
        )
        assertEquals(Member(Slot.SPECIAL1, 20001, true, null, null), party.members[1])
        assertEquals(listOf(10001, 20001), party.startSkills)
        assertEquals(StartHp(BigDecimal("111"), BigDecimal("1000")), party.startHp)

        val first = assertIs<Step.Card>(party.steps[0])
        assertEquals("s1", first.id)
        assertEquals(Timing.Cost(BigDecimal("6.5")), first.timing)
        assertEquals(Block.Ex("b1", 20001, null, Target.Student(10001), null), first.blocks[0])
        assertEquals(Block.Ex("b2", 10001, null, Target.Boss, null), first.blocks[1])
        assertEquals("치명타가 안 뜨면 다시 시작", first.memo)

        val second = assertIs<Step.Card>(party.steps[1])
        assertEquals(Timing.TimeRemaining("03:30.000"), second.timing)
        assertEquals(Block.Gimmick("b3", 31, null), second.blocks[0])
        assertEquals(Block.Ex("b4", 10001, null, Target.Gimmick(32), null), second.blocks[1])
        assertNull(second.memo)

        assertEquals(Step.Divider("s3", "2페이즈"), party.steps[2])

        val fourth = assertIs<Step.Card>(party.steps[3])
        assertSame(Timing.None, fourth.timing)
        assertEquals(Block.Custom("b5", "목록에 없는 기믹"), fourth.blocks[0])
        assertEquals(Block.Ex("b6", 10001, "변형 이름", Target.Custom("좌 컨트롤러"), null), fourth.blocks[1])
    }

    @Test
    fun `writing the example back gives the same JSON tree`() {
        val written = mapper.writeValueAsString(TacticExample.document())
        assertEquals(mapper.readTree(TacticExample.json), mapper.readTree(written))
    }

    // ---- the settings themselves ----

    /** Spec 6.3 "사본 블록": the same shape as a skill block, without `variant`. */
    @Test
    fun `a copy block reads and writes back the same`() {
        val json =
            doc(
                steps =
                    card(
                        """{"type":"copy","id":"b1","studentId":10001,"target":{"kind":"boss"}},""" +
                            """{"type":"copy","id":"b2","studentId":20001}""",
                    ),
            )
        val card = assertIs<Step.Card>(mapper.readValue(json, TacticDocument::class.java).parties[0].steps[0])
        assertEquals(listOf(Block.Copy("b1", 10001, Target.Boss), Block.Copy("b2", 20001, null)), card.blocks)
        val written = mapper.writeValueAsString(mapper.readValue(json, TacticDocument::class.java))
        assertEquals(mapper.readTree(json), mapper.readTree(written))
    }

    /** Spec 6.3 "Target of a gimmick block": an optional target, as a skill block's. */
    @Test
    fun `a gimmick block reads and writes back the same, with a target or without`() {
        val json =
            doc(
                steps =
                    card(
                        """{"type":"gimmick","id":"b1","gimmickId":9,""" +
                            """"target":{"kind":"student","studentId":10001}},""" +
                            """{"type":"gimmick","id":"b2","gimmickId":9}""",
                    ),
            )
        val card = assertIs<Step.Card>(mapper.readValue(json, TacticDocument::class.java).parties[0].steps[0])
        assertEquals(
            listOf(Block.Gimmick("b1", 9, Target.Student(10001)), Block.Gimmick("b2", 9, null)),
            card.blocks,
        )
        val written = mapper.writeValueAsString(mapper.readValue(json, TacticDocument::class.java))
        assertEquals(mapper.readTree(json), mapper.readTree(written))
    }

    @TestFactory
    fun `a copy block has no variant and still needs its student`(): List<DynamicTest> =
        cases(
            Case(
                "a variant on a copy",
                doc(steps = card("""{"type":"copy","id":"b1","studentId":10001,"variant":"x"}""")),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/variant",
            ),
            Case(
                "a copy without its student",
                doc(steps = card("""{"type":"copy","id":"b1"}""")),
                INVALID,
                "$BLOCK_PATH/studentId",
            ),
            Case(
                "a copy in another case",
                doc(steps = card("""{"type":"Copy","id":"b1","studentId":10001}""")),
                UNKNOWN_KIND,
                BLOCK_PATH,
            ),
        )

    /** Spec 6.3 "EX 단계 태그": an `ex` block may name a tag; without one it is a plain EX. */
    @Test
    fun `an EX block's tag reads and writes back the same`() {
        val json =
            doc(
                steps =
                    card(
                        """{"type":"ex","id":"b1","studentId":10111,"target":{"kind":"boss"},"exTagId":12},""" +
                            """{"type":"ex","id":"b2","studentId":10111}""",
                    ),
            )
        val card = assertIs<Step.Card>(mapper.readValue(json, TacticDocument::class.java).parties[0].steps[0])
        assertEquals(
            listOf(Block.Ex("b1", 10111, null, Target.Boss, 12), Block.Ex("b2", 10111, null, null, null)),
            card.blocks,
        )
        val written = mapper.writeValueAsString(mapper.readValue(json, TacticDocument::class.java))
        assertEquals(mapper.readTree(json), mapper.readTree(written))
        assertFalse("exTagId" in written.substringAfter("\"b2\""), "no tag, no property")
    }

    /** Spec 6.3 "Clear time per party": read and written back as it is; the validator checks it. */
    @Test
    fun `a party's clear time reads and writes back the same`() {
        val json = doc(party(extra = ""","clearTime":"1:39.966""""))
        val read = mapper.readValue(json, TacticDocument::class.java)
        assertEquals("1:39.966", read.parties[0].clearTime)
        assertEquals(mapper.readTree(json), mapper.readTree(mapper.writeValueAsString(read)))
        assertFalse("clearTime" in mapper.writeValueAsString(mapper.readValue(doc(), TacticDocument::class.java)))
    }

    /** Spec 6.3 "Second target of an EX block": read and written back as it is; the validator checks it. */
    @Test
    fun `an EX block's second target reads and writes back the same`() {
        val json =
            doc(
                steps =
                    card(
                        """{"type":"ex","id":"b1","studentId":20060,"target":{"kind":"student","studentId":10001},""" +
                            """"exTagId":26,"secondTarget":{"kind":"student","studentId":10002}}""",
                    ),
            )
        val card = assertIs<Step.Card>(mapper.readValue(json, TacticDocument::class.java).parties[0].steps[0])
        assertEquals(
            listOf(Block.Ex("b1", 20060, null, Target.Student(10001), 26, Target.Student(10002))),
            card.blocks,
        )
        assertEquals(
            mapper.readTree(json),
            mapper.readTree(mapper.writeValueAsString(mapper.readValue(json, TacticDocument::class.java))),
        )
    }

    @TestFactory
    fun `only an EX block takes a tag, and only as a whole number`(): List<DynamicTest> =
        cases(
            Case(
                "a tag on a basic skill",
                doc(steps = card("""{"type":"basic","id":"b1","studentId":10001,"exTagId":12}""")),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/exTagId",
            ),
            Case(
                "a second target on a basic skill",
                doc(steps = card("""{"type":"basic","id":"b1","studentId":10001,"secondTarget":{"kind":"boss"}}""")),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/secondTarget",
            ),
            Case(
                "a tag on a copy",
                doc(steps = card("""{"type":"copy","id":"b1","studentId":10001,"exTagId":12}""")),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/exTagId",
            ),
            Case(
                "12.5 as a tag",
                doc(steps = card("""{"type":"ex","id":"b1","studentId":10001,"exTagId":12.5}""")),
                INVALID,
                "$BLOCK_PATH/exTagId",
            ),
            Case(
                "a tag as text",
                doc(steps = card("""{"type":"ex","id":"b1","studentId":10001,"exTagId":"12"}""")),
                INVALID,
                "$BLOCK_PATH/exTagId",
            ),
        )

    @Test
    fun `the strict settings are on`() {
        assertTrue(mapper.isEnabled(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES))
        assertTrue(mapper.isEnabled(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES))
        assertTrue(mapper.isEnabled(DeserializationFeature.FAIL_ON_INVALID_SUBTYPE))
        assertTrue(mapper.isEnabled(DeserializationFeature.FAIL_ON_TRAILING_TOKENS))
        assertFalse(mapper.isEnabled(DeserializationFeature.ACCEPT_FLOAT_AS_INT))
        assertTrue(mapper.isEnabled(EnumFeature.FAIL_ON_NUMBERS_FOR_ENUMS))
        assertTrue(mapper.isEnabled(StreamReadFeature.STRICT_DUPLICATE_DETECTION))
        assertFalse(mapper.isEnabled(MapperFeature.ALLOW_COERCION_OF_SCALARS))
        for (shape in listOf(CoercionInputShape.Integer, CoercionInputShape.Float, CoercionInputShape.Boolean)) {
            assertEquals(
                CoercionAction.Fail,
                mapper.deserializationConfig().findCoercionAction(LogicalType.Textual, String::class.java, shape),
                "text from $shape",
            )
        }
        val limits = mapper.tokenStreamFactory().streamReadConstraints()
        assertEquals(1024L * 1024, limits.maxDocumentLength)
        assertEquals(32, limits.maxNestingDepth)
        assertEquals(32, limits.maxNumberLength)
    }

    // ---- rejected inputs ----

    /** The settings the strict mapper adds (plan section 4, "더한 설정"), one line at a time. */
    @TestFactory
    fun `the added settings reject`(): List<DynamicTest> =
        cases(
            // ACCEPT_FLOAT_AS_INT off
            Case("10001.5 as a student", doc(member(studentId = "10001.5")), INVALID, MEMBER_PATH + "/studentId"),
            Case("10001.0 as a student", doc(member(studentId = "10001.0")), INVALID, MEMBER_PATH + "/studentId"),
            Case("1e4 as a student", doc(member(studentId = "1e4")), INVALID, MEMBER_PATH + "/studentId"),
            Case("1.5 as the schema version", """{"schemaVersion":1.5,"parties":[]}""", INVALID, "/schemaVersion"),
            Case(
                "31.5 as a gimmick",
                doc(steps = card("""{"type":"gimmick","id":"b1","gimmickId":31.5}""")),
                INVALID,
                "$BLOCK_PATH/gimmickId",
            ),
            Case(
                "5.5 as a star",
                doc(member(extra = ""","spec":{"star":5.5}""")),
                INVALID,
                "$MEMBER_PATH/spec/star",
            ),
            // Textual coercion fails
            Case("123 as a label", doc(steps = divider("123")), INVALID, "$STEP_PATH/label"),
            Case("1.5 as a label", doc(steps = divider("1.5")), INVALID, "$STEP_PATH/label"),
            Case("true as a label", doc(steps = divider("true")), INVALID, "$STEP_PATH/label"),
            Case(
                "a number as a party's clear time",
                doc(party(extra = ""","clearTime":99.966""")),
                INVALID,
                "/parties/0/clearTime",
            ),
            Case(
                "123 as an ID",
                doc(steps = """{"kind":"divider","id":123,"label":"x"}"""),
                INVALID,
                "$STEP_PATH/id",
            ),
            // FAIL_ON_NUMBERS_FOR_ENUMS
            Case("0 as a slot", doc(member(slot = "0")), INVALID, "$MEMBER_PATH/slot"),
            Case(
                "a text as the HP bars",
                doc(party(extra = ""","startHp":{"bars":"6000"}""")),
                INVALID,
                "/parties/0/startHp/bars",
            ),
            Case(
                "1 as 퍼펙트 적용",
                doc(member(extra = ""","perfect":1""")),
                INVALID,
                "$MEMBER_PATH/perfect",
            ),
            Case("0 as a content", create(content = "0"), INVALID, "/content", CreateTacticRequest::class.java),
            // STRICT_DUPLICATE_DETECTION
            Case(
                "a key twice in a member",
                save(doc(member(extra = ""","studentId":10002"""))),
                DUPLICATE,
                "/tactic/document/parties/0/members/0",
                SaveTacticRequest::class.java,
            ),
            Case(
                "a key twice at the top",
                """{"revision":0,"revision":1,"draft":{}}""",
                DUPLICATE,
                "",
                SaveDraftRequest::class.java,
            ),
            Case(
                "a key twice inside a draft",
                """{"revision":0,"draft":{"a":1,"a":2}}""",
                DUPLICATE,
                "/draft",
                SaveDraftRequest::class.java,
            ),
            // FAIL_ON_TRAILING_TOKENS
            Case("trailing content", doc() + " {}", INVALID, ""),
            // Parser limits
            Case(
                "a number of 33 characters",
                doc(steps = card(timing = """{"type":"cost","value":${"1".repeat(33)}}""")),
                TacticReason.TOO_LARGE,
                "$STEP_PATH/timing",
            ),
            Case(
                "nesting deeper than 32",
                """{"revision":0,"draft":${"[".repeat(32)}${"]".repeat(32)}}""",
                TacticReason.TOO_LARGE,
                "/draft",
                SaveDraftRequest::class.java,
            ),
        )

    /** Rejected by Jackson 3 already; kept against regressions (plan section 4, "이미 거절하는 것"). */
    @TestFactory
    fun `the inputs Jackson rejects anyway stay rejected`(): List<DynamicTest> =
        cases(
            // Values written as text
            Case("\"10001\" as a student", doc(member(studentId = "\"10001\"")), INVALID, "$MEMBER_PATH/studentId"),
            Case("\"0\" as a slot", doc(member(slot = "\"0\"")), INVALID, "$MEMBER_PATH/slot"),
            Case("the constant name of a slot", doc(member(slot = "\"STRIKER1\"")), INVALID, "$MEMBER_PATH/slot"),
            Case("an empty slot", doc(member(slot = "\"\"")), INVALID, "$MEMBER_PATH/slot"),
            Case("\"true\" as assist", doc(member(assist = "\"true\"")), INVALID, "$MEMBER_PATH/assist"),
            Case(
                "\"6.5\" as a cost",
                doc(steps = card(timing = """{"type":"cost","value":"6.5"}""")),
                INVALID,
                "$STEP_PATH/timing/value",
            ),
            Case(
                "\"3\" as a gimmick",
                doc(steps = card("""{"type":"gimmick","id":"b1","gimmickId":"3"}""")),
                INVALID,
                "$BLOCK_PATH/gimmickId",
            ),
            // Wrong types
            Case("1 as assist", doc(member(assist = "1")), INVALID, "$MEMBER_PATH/assist"),
            Case("a timing as text", doc(steps = card(timing = "\"cost\"")), UNKNOWN_KIND, "$STEP_PATH/timing"),
            // Kinds
            Case(
                "an unknown timing type",
                doc(steps = card(timing = """{"type":"later"}""")),
                UNKNOWN_KIND,
                "$STEP_PATH/timing",
            ),
            Case(
                "a timing type in another case",
                doc(steps = card(timing = """{"type":"Auto"}""")),
                UNKNOWN_KIND,
                "$STEP_PATH/timing",
            ),
            Case(
                "a value on a timing that has none",
                doc(steps = card(timing = """{"type":"immediate","value":1}""")),
                UNKNOWN_PROPERTY,
                "$STEP_PATH/timing/value",
            ),
            Case(
                "an unknown block type",
                doc(steps = card("""{"type":"ultimate","id":"b1"}""")),
                UNKNOWN_KIND,
                BLOCK_PATH,
            ),
            Case(
                "a kind in another case",
                doc(steps = """{"kind":"Card","id":"s1","timing":{"type":"none"},"blocks":[]}"""),
                UNKNOWN_KIND,
                STEP_PATH,
            ),
            Case(
                "a number as the kind",
                doc(steps = """{"kind":1,"id":"s1","label":"x"}"""),
                UNKNOWN_KIND,
                STEP_PATH,
            ),
            Case(
                "the kind twice",
                doc(steps = """{"kind":"divider","kind":"card","id":"s1","label":"x"}"""),
                DUPLICATE,
                STEP_PATH,
            ),
            // Missing values and null
            Case("a missing ID", doc(steps = """{"kind":"divider","label":"x"}"""), INVALID, "$STEP_PATH/id"),
            Case(
                "a missing list",
                doc("""{"members":[],"startSkills":[]}"""),
                INVALID,
                "/parties/0/steps",
            ),
            Case(
                "a missing boolean",
                doc(party("""{"slot":"striker1","studentId":10001}""")),
                INVALID,
                "$MEMBER_PATH/assist",
            ),
            Case(
                "a missing student",
                doc(party("""{"slot":"striker1","assist":false}""")),
                INVALID,
                "$MEMBER_PATH/studentId",
            ),
            Case("null in a list", doc(steps = card("null")), INVALID, "$STEP_PATH/blocks/0"),
            Case("null for a non-null item", doc(member(studentId = "null")), INVALID, "$MEMBER_PATH/studentId"),
            // Wrong shapes
            Case(
                "an object as a list",
                doc("""{"members":{},"startSkills":[],"steps":[]}"""),
                INVALID,
                "/parties/0/members",
            ),
            Case(
                "a single value as a list",
                doc("""{"members":1,"startSkills":[],"steps":[]}"""),
                INVALID,
                "/parties/0/members",
            ),
            Case("an Int overflow", doc(member(studentId = "99999999999")), INVALID, "$MEMBER_PATH/studentId"),
            Case(
                "an Int overflow outside the document",
                save(doc(), extra = ""","seasonId":99999999999999999999"""),
                INVALID,
                "/tactic/seasonId",
                SaveTacticRequest::class.java,
            ),
            Case(
                "a float as a student in a save request",
                save(doc(member(studentId = "10001.5"))),
                INVALID,
                "/tactic/document/parties/0/members/0/studentId",
                SaveTacticRequest::class.java,
            ),
            // JSON syntax
            Case("a comment", "/* c */" + doc(), MALFORMED, ""),
            Case("single quotes", """{'schemaVersion':1,'parties':[]}""", MALFORMED, ""),
            Case(
                "NaN",
                doc(steps = card(timing = """{"type":"cost","value":NaN}""")),
                MALFORMED,
                "$STEP_PATH/timing",
            ),
            Case("a value missing after the colon", """{"revision":}""", MALFORMED, "", SaveDraftRequest::class.java),
            Case("a body that does not end", """{"revision":0""", MALFORMED, "", SaveDraftRequest::class.java),
            // A @JsonValue enum takes its code, not its constant name
            Case(
                "the constant name of a content",
                create(content = "\"TOTAL_ASSAULT\""),
                INVALID,
                "/content",
                CreateTacticRequest::class.java,
            ),
        )

    /** Every layer of the document refuses an item spec 6.3 does not have (6.5-10). */
    @TestFactory
    fun `unknown properties are rejected on every layer`(): List<DynamicTest> {
        val x = ""","extra":1"""
        return cases(
            Case("document", """{"schemaVersion":2,"parties":[]$x}""", UNKNOWN_PROPERTY, "/extra"),
            Case("party", doc(party(extra = x)), UNKNOWN_PROPERTY, "/parties/0/extra"),
            Case("member", doc(member(extra = x)), UNKNOWN_PROPERTY, "$MEMBER_PATH/extra"),
            Case("spec", doc(member(extra = ""","spec":{"star":5$x}""")), UNKNOWN_PROPERTY, "$MEMBER_PATH/spec/extra"),
            Case(
                "skills",
                doc(member(extra = ""","spec":{"skills":{"ex":5$x}}""")),
                UNKNOWN_PROPERTY,
                "$MEMBER_PATH/spec/skills/extra",
            ),
            Case(
                "potential",
                doc(member(extra = ""","spec":{"potential":{"maxHp":5$x}}""")),
                UNKNOWN_PROPERTY,
                "$MEMBER_PATH/spec/potential/extra",
            ),
            // Step 6's stats became the potential levels (plan step 9, section 3.2): V7 removed it.
            Case(
                "old stats",
                doc(member(extra = ""","spec":{"stats":{"hp":5}}""")),
                UNKNOWN_PROPERTY,
                "$MEMBER_PATH/spec/stats",
            ),
            Case(
                "start HP",
                doc(party(extra = ""","startHp":{"bars":1$x}""")),
                UNKNOWN_PROPERTY,
                "/parties/0/startHp/extra",
            ),
            Case(
                "the start HP of version 1",
                doc(party(extra = ""","startHp":{"value":1,"unit":"bar"}""")),
                UNKNOWN_PROPERTY,
                "/parties/0/startHp/value",
            ),
            Case("card", doc(steps = card(extra = x)), UNKNOWN_PROPERTY, "$STEP_PATH/extra"),
            Case(
                "divider",
                doc(steps = """{"kind":"divider","id":"s1","label":"x"$x}"""),
                UNKNOWN_PROPERTY,
                "$STEP_PATH/extra",
            ),
            Case(
                "cost timing",
                doc(steps = card(timing = """{"type":"cost","value":1$x}""")),
                UNKNOWN_PROPERTY,
                "$STEP_PATH/timing/extra",
            ),
            Case(
                "time remaining timing",
                doc(steps = card(timing = """{"type":"timeRemaining","value":"03:30.000"$x}""")),
                UNKNOWN_PROPERTY,
                "$STEP_PATH/timing/extra",
            ),
            Case(
                "no timing",
                doc(steps = card(timing = """{"type":"none"$x}""")),
                UNKNOWN_PROPERTY,
                "$STEP_PATH/timing/extra",
            ),
            Case(
                "EX block",
                doc(steps = card("""{"type":"ex","id":"b1","studentId":1$x}""")),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/extra",
            ),
            Case(
                "basic block",
                doc(steps = card("""{"type":"basic","id":"b1","studentId":1$x}""")),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/extra",
            ),
            Case(
                "copy block",
                doc(steps = card("""{"type":"copy","id":"b1","studentId":1$x}""")),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/extra",
            ),
            Case(
                "gimmick block",
                doc(steps = card("""{"type":"gimmick","id":"b1","gimmickId":1$x}""")),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/extra",
            ),
            Case(
                "custom block",
                doc(steps = card("""{"type":"custom","id":"b1","label":"x"$x}""")),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/extra",
            ),
            Case(
                "student target",
                doc(steps = card(ex("""{"kind":"student","studentId":1$x}"""))),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/target/extra",
            ),
            Case(
                "boss target",
                doc(steps = card(ex("""{"kind":"boss"$x}"""))),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/target/extra",
            ),
            Case(
                "gimmick target",
                doc(steps = card(ex("""{"kind":"gimmick","gimmickId":1$x}"""))),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/target/extra",
            ),
            Case(
                "custom target",
                doc(steps = card(ex("""{"kind":"custom","label":"x"$x}"""))),
                UNKNOWN_PROPERTY,
                "$BLOCK_PATH/target/extra",
            ),
            Case(
                "request",
                """{"revision":0,"draft":{}$x}""",
                UNKNOWN_PROPERTY,
                "/extra",
                SaveDraftRequest::class.java,
            ),
            Case(
                "content",
                save(doc(), extra = x),
                UNKNOWN_PROPERTY,
                "/tactic/extra",
                SaveTacticRequest::class.java,
            ),
        )
    }

    @Test
    fun `a body over 1 MiB is rejected`() {
        val frame = """{"revision":0,"draft":{"x":""}}""".length

        fun body(length: Int) = """{"revision":0,"draft":{"x":"${"a".repeat(length - frame)}"}}""".toByteArray()

        val limit = TacticJson.MAX_REQUEST_LENGTH
        assertEquals(limit, body(limit).size)
        mapper.readValue(body(limit), SaveDraftRequest::class.java)

        val error =
            assertFailsWith<JacksonException> { mapper.readValue(body(limit + 1), SaveDraftRequest::class.java) }
        assertEquals(TacticReason.TOO_LARGE, TacticJsonErrors.reasonOf(error))
    }

    @Test
    fun `the parser limits sit just above what is accepted`() {
        mapper.readValue(
            doc(steps = card(timing = """{"type":"cost","value":${"1".repeat(32)}}""")),
            TacticDocument::class.java,
        )
        mapper.readValue("""{"revision":0,"draft":${"[".repeat(31)}${"]".repeat(31)}}""", SaveDraftRequest::class.java)
    }

    @Test
    fun `a repeated key is told by the start of Jackson's message`() {
        val error = assertFailsWith<StreamReadException> { mapper.readTree("""{"a":1,"a":2}""") }
        assertTrue(error.originalMessage.startsWith(TacticJsonErrors.DUPLICATE_PROPERTY_MESSAGE), error.originalMessage)
    }

    @Test
    fun `an empty body has no cause and is malformed JSON`() {
        assertEquals(TacticError(MALFORMED, ""), TacticJsonErrors.errorOf(null))
    }

    @Test
    fun `a pointer escapes tilde and slash`() {
        val error =
            assertFailsWith<JacksonException> {
                mapper.readValue("""{"revision":0,"draft":{},"a/~b":1}""", SaveDraftRequest::class.java)
            }
        assertEquals(TacticError(UNKNOWN_PROPERTY, "/a~1~0b"), TacticJsonErrors.errorOf(error))
    }

    // ---- accepted inputs ----

    @Test
    fun `what both mappers accept is still accepted`() {
        // A missing nullable item reads as null.
        val party = mapper.readValue(doc(), TacticDocument::class.java).parties.single()
        assertNull(party.name)
        assertNull(party.startHp)
        assertNull(party.members.single().spec)

        // An integer in a BigDecimal place, and the type property after the others.
        val step =
            mapper.readValue(
                doc(steps = card(timing = """{"value":6,"type":"cost"}""")),
                TacticDocument::class.java,
            )
        assertEquals(Timing.Cost(BigDecimal("6")), assertIs<Step.Card>(step.parties[0].steps[0]).timing)

        // A code.
        assertEquals(
            Content.TOTAL_ASSAULT,
            mapper.readValue(create(content = "\"total_assault\""), CreateTacticRequest::class.java).content,
        )
    }

    @Test
    fun `a draft keeps what the document types would refuse`() {
        val draft = """{"title":"덜 쓴 제목","unknown":[1,"x",null],"document":{"parties":[{"members":[{"slot":0}]}]}}"""
        val request = mapper.readValue("""{"revision":3,"draft":$draft}""", SaveDraftRequest::class.java)
        assertEquals(3, request.revision)
        assertEquals(mapper.readTree(draft), request.draft)
    }

    // ---- writing ----

    @Test
    fun `kinds and decimals are written as in spec 6_3`() {
        assertEquals("""{"type":"none"}""", mapper.writeValueAsString(Timing.None))
        assertEquals("""{"type":"auto"}""", mapper.writeValueAsString(Timing.Auto))
        assertEquals("""{"type":"immediate"}""", mapper.writeValueAsString(Timing.Immediate))
        assertEquals("""{"kind":"boss"}""", mapper.writeValueAsString(Target.Boss))
        assertEquals("""{"type":"cost","value":6.50}""", mapper.writeValueAsString(Timing.Cost(BigDecimal("6.50"))))
    }

    @Test
    fun `null items are left out everywhere in the document`() {
        val document =
            TacticDocument(
                2,
                listOf(
                    Party(
                        name = null,
                        members =
                            listOf(
                                Member(
                                    Slot.STRIKER1,
                                    10001,
                                    false,
                                    MemberSpec(
                                        level = null,
                                        star = null,
                                        weaponStar = null,
                                        weaponLevel = null,
                                        skills = SkillLevels(null, null, null, null),
                                        equipmentTiers = null,
                                        uniqueItemTier = null,
                                        bondRank = null,
                                        potential = Potential(null, null, null),
                                    ),
                                    null,
                                ),
                                Member(Slot.SPECIAL1, 20001, false, null, null),
                            ),
                        startSkills = emptyList(),
                        startHp = null,
                        steps =
                            listOf(
                                Step.Card(
                                    "s1",
                                    Timing.None,
                                    listOf(
                                        Block.Ex("b1", 10001, null, null, null),
                                        Block.Basic("b2", 10001, null, null),
                                    ),
                                    null,
                                    null,
                                ),
                            ),
                    ),
                ),
            )
        val tree = mapper.readTree(mapper.writeValueAsString(document))

        assertEquals(emptyList(), nullsIn(tree))
        val member = tree["parties"][0]["members"][0]
        assertEquals(mapper.readTree("""{"skills":{},"potential":{}}"""), member["spec"])
        assertFalse(tree["parties"][0]["members"][1].has("spec"))
        assertEquals(
            mapper.readTree("""{"type":"ex","id":"b1","studentId":10001}"""),
            tree["parties"][0]["steps"][0]["blocks"][0],
        )
        assertEquals(
            mapper.readTree(doc().replace(MEMBER, "")),
            mapper.readTree(mapper.writeValueAsString(emptyParty())),
        )
    }

    @Test
    fun `the envelopes write their nulls`() {
        val edit =
            TacticEditResponse(
                publicId = "u1Yt0m3nGQ2pXk9V7a8bZw",
                revision = 0,
                visibility = Visibility.PRIVATE,
                hidden = false,
                tactic = content(),
                updatedAt = Instant.parse("2026-11-27T01:00:00Z"),
                exTags = emptyList(),
                pictures = emptyMap(),
                draft = null,
                draftSavedAt = null,
            )
        val tree = mapper.readTree(mapper.writeValueAsString(edit))

        assertTrue(tree["draft"].isNull)
        assertTrue(tree["draftSavedAt"].isNull)
        assertEquals("private", tree["visibility"].stringValue())
        val tactic = tree["tactic"]
        for (name in listOf("seasonId", "videoUrl", "score", "clearTime")) {
            assertTrue(tactic.has(name) && tactic[name].isNull, name)
        }
        assertEquals("total_assault", tactic["content"].stringValue())
    }

    @Test
    fun `the read response keeps the names of its booleans and writes instants as text`() {
        val at = Instant.parse("2026-11-27T01:00:00Z")
        val response =
            TacticResponse(
                publicId = "u1Yt0m3nGQ2pXk9V7a8bZw",
                author = TacticAuthor("선생님"),
                mine = false,
                visibility = Visibility.LINK,
                hidden = false,
                isFork = true,
                forkedFrom = TacticForkedFrom(false, null, null),
                likeCount = 2,
                liked = true,
                tactic = content(),
                gimmicks = listOf(TacticGimmick(31, "그로기", false, arrowBefore = true, studentTarget = false)),
                exTags = emptyList(),
                boss = TacticBoss("binah", "비나", ArmorType.HEAVY, null, null, null, PortraitFace.CENTER, null),
                season = null,
                students =
                    listOf(
                        TacticStudent(
                            10001,
                            "호시노",
                            null,
                            null,
                            formNo = null,
                            AttackType.PIERCE,
                            hasUniqueItem = true,
                        ),
                        TacticStudent(
                            10002,
                            "호시노(무장)",
                            null,
                            null,
                            formNo = 2,
                            AttackType.EXPLOSION,
                            hasUniqueItem = false,
                        ),
                    ),
                pictures = emptyMap(),
                createdAt = at,
                updatedAt = at,
                publishedAt = at,
            )
        val tree = mapper.readTree(mapper.writeValueAsString(response))

        assertTrue(tree["isFork"].booleanValue())
        // An original the viewer may not follow is only that (plan step 11, section 6.2).
        assertEquals(mapper.readTree("""{"available":false}"""), tree["forkedFrom"])
        assertEquals(2, tree["likeCount"].intValue())
        assertTrue(tree["liked"].booleanValue())
        assertFalse(tree.has("bookmarked"))
        assertFalse(tree["mine"].booleanValue())
        assertFalse(tree["hidden"].booleanValue())
        assertEquals("2026-11-27T01:00:00Z", tree["updatedAt"].stringValue())
        assertEquals(
            mapper.readTree(
                """[{"id":31,"name":"그로기","playerAction":false,"arrowBefore":true,"studentTarget":false}]""",
            ),
            tree["gimmicks"],
        )
        // Null fields stay in the body, so the screen can tell "no season" from a missing field.
        assertTrue(tree.has("season") && tree["season"].isNull)
        assertTrue(tree["boss"].has("subArmorType") && tree["boss"]["subArmorType"].isNull)
        assertTrue(tree["boss"].has("portraitUrl") && tree["boss"]["portraitUrl"].isNull)
        assertTrue(tree["boss"].has("lobbyBgUrl") && tree["boss"]["lobbyBgUrl"].isNull)
        assertTrue(tree["boss"].has("attackType") && tree["boss"]["attackType"].isNull)
        assertEquals("heavy", tree["boss"]["armorType"].stringValue())
        assertTrue(tree["students"][0]["imageUrl"].isNull)
        // Null without a form number, like imageUrl (plan step 8, section 3.6).
        assertTrue(tree["students"][0].has("formNo") && tree["students"][0]["formNo"].isNull)
        assertEquals(2, tree["students"][1]["formNo"].intValue())
        // The card's color, as the code `GET /students` writes (plan 3.2b).
        assertEquals("explosion", tree["students"][1]["attackType"].stringValue())
    }

    @Test
    fun `an error body leaves out what it does not have`() {
        val body = TacticProblem.of(TacticProblemCode.TACTIC_NOT_FOUND)
        assertEquals(
            mapper.readTree(
                """{"title":"Not Found","status":404,"detail":"No such tactic.","code":"tacticNotFound"}""",
            ),
            mapper.readTree(mapper.writeValueAsString(body)),
        )
        val rejected =
            TacticProblem.of(
                TacticProblemCode.TACTIC_REJECTED,
                errors =
                    listOf(
                        TacticError(TacticReason.UNKNOWN_STUDENT, "/tactic/document/parties/0/members/1/studentId"),
                    ),
            )
        assertEquals(
            mapper.readTree(
                """[{"reason":"unknownStudent","path":"/tactic/document/parties/0/members/1/studentId"}]""",
            ),
            mapper.readTree(mapper.writeValueAsString(rejected))["errors"],
        )
    }

    // ---- stored length ----

    @Test
    fun `stored length counts the jsonb shape in UTF-16 units`() {
        assertEquals(
            """{"a": 1, "b": [1, 2]}""".length,
            TacticJson.storedLength(mapper.readTree("""{"a":1,"b":[1,2]}""")),
        )
        assertEquals(2, TacticJson.storedLength(mapper.readTree("{}")))
        assertEquals(2, TacticJson.storedLength(mapper.readTree("[]")))
        // jsonb writes numbers without an exponent.
        assertEquals(32, TacticJson.storedLength(mapper.readTree("1e31")))
        assertEquals(4, TacticJson.storedLength(mapper.readTree("\"\\n\"")))
        // An emoji is two UTF-16 units.
        assertEquals(4, TacticJson.storedLength(mapper.readTree("\"👍\"")))
        assertEquals(4, TacticJson.storedLength(mapper.readTree("true")))
        assertEquals(4, TacticJson.storedLength(mapper.readTree("null")))
    }

    @Test
    fun `stored length of 6_50 depends on how the node was made`() {
        // A document: valueToTree keeps the BigDecimal.
        val cost: JsonNode = mapper.valueToTree(Timing.Cost(BigDecimal("6.50")))
        assertEquals("""{"type": "cost", "value": 6.50}""".length, TacticJson.storedLength(cost))
        // A draft: the request mapper reads a decimal as a double.
        assertEquals(3, TacticJson.storedLength(mapper.readTree("6.50")))
    }

    @Test
    fun `plain length matches toPlainString`() {
        listOf(
            "0",
            "-0",
            "0E+5",
            "0E-5",
            "0.000",
            "6.50",
            "-6.50",
            "1e31",
            "-1e31",
            "1e-29",
            "0.005",
            "-0.005",
            "123.456",
            "1.23E+5",
            "1.23E-5",
            "12345678901234567890",
            "-1E+3",
            "9.99E-321",
        ).forEach {
            val value = BigDecimal(it)
            assertEquals(value.toPlainString().length.toLong(), TacticJson.plainLength(value), it)
        }
    }

    @Test
    fun `stored length counts a huge exponent without writing the digits`() {
        val cost: JsonNode = mapper.valueToTree(Timing.Cost(BigDecimal("1e999999999")))
        assertEquals(
            """{"type": "cost", "value": }""".length + 1_000_000_000,
            TacticJson.storedLength(cost),
        )
        // Three of them pass Int.MAX_VALUE; the count stays there instead of wrapping below zero.
        val three: JsonNode = mapper.valueToTree(List(3) { BigDecimal("1e999999999") })
        assertEquals(Int.MAX_VALUE, TacticJson.storedLength(three))
    }

    // ---- helpers ----

    private class Case(
        val name: String,
        val json: String,
        val reason: TacticReason,
        val path: String,
        val type: Class<*> = TacticDocument::class.java,
    )

    private fun cases(vararg cases: Case): List<DynamicTest> =
        cases.map { case ->
            dynamicTest(case.name) {
                val error = assertFailsWith<JacksonException>(case.json) { mapper.readValue(case.json, case.type) }
                assertEquals(TacticError(case.reason, case.path), TacticJsonErrors.errorOf(error), error.message)
            }
        }

    private fun nullsIn(
        node: JsonNode,
        path: String = "",
    ): List<String> =
        when {
            node.isNull -> listOf(path)
            node.isObject -> node.properties().flatMap { (key, value) -> nullsIn(value, "$path/$key") }
            node.isArray -> node.values().flatMapIndexed { i, value -> nullsIn(value, "$path/$i") }
            else -> emptyList()
        }

    private fun emptyParty() = TacticDocument(2, listOf(Party(null, emptyList(), emptyList(), null, emptyList())))

    private fun content() =
        TacticContent(
            title = "3파티 인세인",
            description = "",
            bossKey = "alpha",
            content = Content.TOTAL_ASSAULT,
            terrain = Terrain.OUTDOOR,
            armorType = ArmorType.HEAVY,
            difficulty = Difficulty.INSANE,
            seasonId = null,
            videoUrl = null,
            score = null,
            clearTime = null,
            document = TacticDocument(2, emptyList()),
        )

    private companion object {
        val INVALID = TacticReason.INVALID_VALUE
        val DUPLICATE = TacticReason.DUPLICATE_PROPERTY
        val UNKNOWN_KIND = TacticReason.UNKNOWN_KIND
        val UNKNOWN_PROPERTY = TacticReason.UNKNOWN_PROPERTY
        val MALFORMED = TacticReason.MALFORMED_JSON

        const val MEMBER = """{"slot":"striker1","studentId":10001,"assist":false}"""
        const val MEMBER_PATH = "/parties/0/members/0"
        const val STEP_PATH = "/parties/0/steps/0"
        const val BLOCK_PATH = "/parties/0/steps/0/blocks/0"

        fun member(
            slot: String = "\"striker1\"",
            studentId: String = "10001",
            assist: String = "false",
            extra: String = "",
        ) = """{"slot":$slot,"studentId":$studentId,"assist":$assist$extra}"""

        fun party(
            members: String = MEMBER,
            steps: String = "",
            extra: String = "",
        ) = """{"members":[$members],"startSkills":[],"steps":[$steps]$extra}"""

        /** A document with one party. The argument is the party, or a member of the default one. */
        fun doc(
            partyOrMember: String = party(),
            steps: String = "",
        ): String {
            val party =
                when {
                    partyOrMember.startsWith("""{"slot"""") -> party(partyOrMember, steps)
                    steps.isNotEmpty() -> party(steps = steps)
                    else -> partyOrMember
                }
            return """{"schemaVersion":2,"parties":[$party]}"""
        }

        fun card(
            blocks: String = "",
            timing: String = """{"type":"none"}""",
            extra: String = "",
        ) = """{"kind":"card","id":"s1","timing":$timing,"blocks":[$blocks]$extra}"""

        fun divider(label: String) = """{"kind":"divider","id":"s1","label":$label}"""

        fun ex(target: String) = """{"type":"ex","id":"b1","studentId":10001,"target":$target}"""

        fun create(content: String) =
            """{"bossKey":"alpha","content":$content,"terrain":"outdoor","armorType":"heavy","difficulty":"insane"}"""

        fun save(
            document: String,
            extra: String = "",
        ) = """{"revision":0,"tactic":{"title":"t","description":"","bossKey":"alpha","content":"total_assault",""" +
            """"terrain":"outdoor","armorType":"heavy","difficulty":"insane","document":$document$extra}}"""
    }
}
