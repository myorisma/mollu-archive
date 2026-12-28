package mollu.archive.tactic

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.tactic.TacticSamples.card
import mollu.archive.tactic.TacticSamples.content
import mollu.archive.tactic.TacticSamples.cost
import mollu.archive.tactic.TacticSamples.divider
import mollu.archive.tactic.TacticSamples.document
import mollu.archive.tactic.TacticSamples.emptyParty
import mollu.archive.tactic.TacticSamples.ex
import mollu.archive.tactic.TacticSamples.gimmick
import mollu.archive.tactic.TacticSamples.member
import mollu.archive.tactic.TacticSamples.party
import mollu.archive.tactic.TacticSamples.spec
import mollu.archive.tactic.TacticTestData.ALPHA
import mollu.archive.tactic.TacticTestData.ALPHA_GIMMICK
import mollu.archive.tactic.TacticTestData.BRAVO
import mollu.archive.tactic.TacticTestData.BRAVO_GIMMICK
import mollu.archive.tactic.TacticTestData.COMMON_GIMMICK
import mollu.archive.tactic.TacticTestData.EX_TAG_10001
import mollu.archive.tactic.TacticTestData.EX_TAG_10001_OFF
import mollu.archive.tactic.TacticTestData.EX_TAG_20001
import mollu.archive.tactic.TacticTestData.EX_TAG_TWO_TARGETS
import mollu.archive.tactic.TacticTestData.FORM_DEALER
import mollu.archive.tactic.TacticTestData.FORM_TANKER
import mollu.archive.tactic.TacticTestData.RETREAT_GIMMICK
import mollu.archive.tactic.TacticTestData.SPECIAL_20001
import mollu.archive.tactic.TacticTestData.SPECIAL_20002
import mollu.archive.tactic.TacticTestData.STRIKER_10001
import mollu.archive.tactic.TacticTestData.STRIKER_9001
import mollu.archive.tactic.document.Block
import mollu.archive.tactic.document.MemberSpec
import mollu.archive.tactic.document.Party
import mollu.archive.tactic.document.Potential
import mollu.archive.tactic.document.SkillLevels
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.StartHp
import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.TacticJson
import mollu.archive.tactic.document.Target
import mollu.archive.tactic.document.Timing
import org.junit.jupiter.api.Assertions.assertTimeoutPreemptively
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.function.ThrowingSupplier
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.EnumSource
import org.junit.jupiter.params.provider.MethodSource
import org.junit.jupiter.params.provider.ValueSource
import java.math.BigDecimal
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Test 2 (plan step 6, section 9): the validator without a database. [FakeReferences] mirrors
 * [TacticTestData] and adds bosses the database tests do not need. Unknown kinds never reach the
 * validator (the mapper refuses them: tests 1 and 6).
 */
class TacticValidatorTest {
    private val validator = TacticValidator(FakeReferences)

    private fun errors(
        tactic: TacticContent,
        visibility: Visibility = Visibility.PRIVATE,
    ): List<TacticError> = validator.validateSave(tactic, visibility)

    private fun assertValid(
        tactic: TacticContent,
        visibility: Visibility = Visibility.PRIVATE,
    ) = assertEquals(emptyList(), errors(tactic, visibility))

    private fun assertOnly(
        reason: TacticReason,
        path: String,
        tactic: TacticContent,
        visibility: Visibility = Visibility.PRIVATE,
    ) = assertEquals(listOf(TacticError(reason, path)), errors(tactic, visibility))

    private fun withParty(party: Party) = content(document = document(listOf(party)))

    private fun withSteps(vararg steps: Step) = withParty(party(steps = steps.toList()))

    private fun withBlocks(vararg blocks: Block) = withSteps(card("s1", blocks = blocks.toList()))

    private val doc = "/tactic/document"
    private val party0 = "$doc/parties/0"

    // ---- what passes ----

    @Test
    fun `the default sample and the spec example pass`() {
        assertEquals(emptyList(), validator.validateSave(content(), Visibility.PUBLIC))
        // The example points at gimmick 32, which is switched off: still accepted (6.5-2).
        assertEquals(
            emptyList(),
            validator.validateSave(content(document = TacticExample.document()), Visibility.PRIVATE),
        )
    }

    // ---- 6.5-1: schema version ----

    @ParameterizedTest
    @ValueSource(ints = [0, 1, 3])
    fun `a schema version other than 2 is refused`(version: Int) {
        assertOnly(
            TacticReason.UNSUPPORTED_SCHEMA_VERSION,
            "$doc/schemaVersion",
            content(document = document(schemaVersion = version)),
        )
    }

    // ---- 6.5-2: students and gimmicks ----

    @Test
    fun `unknown students are refused wherever they stand`() {
        val tactic =
            withParty(
                party(
                    members = listOf(member(Slot.STRIKER1, 99999), member(Slot.SPECIAL1, SPECIAL_20001)),
                    startSkills = emptyList(),
                    steps =
                        listOf(
                            card(
                                "s1",
                                blocks =
                                    listOf(
                                        ex("b1", studentId = 99998),
                                        ex("b2", target = Target.Student(99997)),
                                        Block.Basic("b3", 99996, null, null),
                                        Block.Copy("b4", 99995, null),
                                        Block.Copy("b5", STRIKER_10001, Target.Student(99994)),
                                    ),
                            ),
                        ),
                ),
            )
        assertEquals(
            listOf(
                TacticError(TacticReason.UNKNOWN_STUDENT, "$party0/members/0/studentId"),
                TacticError(TacticReason.UNKNOWN_STUDENT, "$party0/steps/0/blocks/0/studentId"),
                TacticError(TacticReason.UNKNOWN_STUDENT, "$party0/steps/0/blocks/1/target/studentId"),
                TacticError(TacticReason.UNKNOWN_STUDENT, "$party0/steps/0/blocks/2/studentId"),
                TacticError(TacticReason.UNKNOWN_STUDENT, "$party0/steps/0/blocks/3/studentId"),
                TacticError(TacticReason.UNKNOWN_STUDENT, "$party0/steps/0/blocks/4/target/studentId"),
            ),
            errors(tactic),
        )
    }

    /**
     * Spec 6.3 "사본 블록": the server does not look for the copier in the party, nor for the
     * copied student among the members. The party here has neither; the targets follow the skill
     * blocks' rules.
     */
    @Test
    fun `a copy block passes in a party without the copier and of a student who is not a member`() {
        assertValid(
            withBlocks(
                Block.Copy("b1", STRIKER_9001, null),
                Block.Copy("b2", STRIKER_10001, Target.Boss),
                Block.Copy("b3", SPECIAL_20001, Target.Student(STRIKER_9001)),
                Block.Copy("b4", SPECIAL_20001, Target.Gimmick(COMMON_GIMMICK)),
                Block.Copy("b5", SPECIAL_20001, Target.Custom("좌 컨트롤러")),
            ),
        )
        assertOnly(
            TacticReason.GIMMICK_OF_OTHER_BOSS,
            "$party0/steps/0/blocks/0/target/gimmickId",
            withBlocks(Block.Copy("b1", STRIKER_10001, Target.Gimmick(BRAVO_GIMMICK))),
        )
        assertOnly(
            TacticReason.TOO_LONG,
            "$party0/steps/0/blocks/0/target/label",
            withBlocks(Block.Copy("b1", STRIKER_10001, Target.Custom("a".repeat(TacticLimits.LABEL + 1)))),
        )
    }

    @Test
    fun `a gimmick must exist and be common or the tactic boss's`() {
        val tactic =
            withBlocks(
                gimmick("b1", COMMON_GIMMICK),
                gimmick("b2", ALPHA_GIMMICK),
                gimmick("b3", 99),
                gimmick("b4", BRAVO_GIMMICK),
                ex("b5", target = Target.Gimmick(BRAVO_GIMMICK)),
                ex("b6", target = Target.Gimmick(COMMON_GIMMICK)),
            )
        assertEquals(
            listOf(
                TacticError(TacticReason.UNKNOWN_GIMMICK, "$party0/steps/0/blocks/2/gimmickId"),
                TacticError(TacticReason.GIMMICK_OF_OTHER_BOSS, "$party0/steps/0/blocks/3/gimmickId"),
                TacticError(TacticReason.GIMMICK_OF_OTHER_BOSS, "$party0/steps/0/blocks/4/target/gimmickId"),
            ),
            errors(tactic),
        )
    }

    @Test
    fun `an EX step tag must be one of the block's student's, a switched-off one too`() {
        assertValid(
            withBlocks(
                ex("b1", STRIKER_10001, exTagId = EX_TAG_10001),
                ex("b2", STRIKER_10001, exTagId = EX_TAG_10001_OFF, target = Target.Boss),
                ex("b3", SPECIAL_20001, exTagId = EX_TAG_20001),
                ex("b4", STRIKER_10001),
            ),
        )
        assertEquals(
            listOf(
                // Another student's tag, then a tag that does not exist.
                TacticError(TacticReason.UNKNOWN_EX_TAG, "$party0/steps/0/blocks/0/exTagId"),
                TacticError(TacticReason.UNKNOWN_EX_TAG, "$party0/steps/0/blocks/1/exTagId"),
            ),
            errors(
                withBlocks(
                    ex("b1", STRIKER_10001, exTagId = EX_TAG_20001),
                    ex("b2", STRIKER_10001, exTagId = 999),
                ),
            ),
        )
        // An unknown student and its tag: both are named.
        assertEquals(
            listOf(
                TacticError(TacticReason.UNKNOWN_STUDENT, "$party0/steps/0/blocks/0/studentId"),
                TacticError(TacticReason.UNKNOWN_EX_TAG, "$party0/steps/0/blocks/0/exTagId"),
            ),
            errors(withBlocks(ex("b1", 99999, exTagId = EX_TAG_10001))),
        )
    }

    @Test
    fun `a second target is two different students on a tag that takes two`() {
        val one = Target.Student(TacticTestData.SAME_NAME_TANKER)
        val two = Target.Student(TacticTestData.SAME_NAME_DEALER)
        assertValid(
            withBlocks(
                ex("b1", STRIKER_10001, exTagId = EX_TAG_TWO_TARGETS, target = one, secondTarget = two),
                ex("b2", STRIKER_10001, exTagId = EX_TAG_TWO_TARGETS, target = one),
                ex("b3", STRIKER_10001, exTagId = EX_TAG_TWO_TARGETS),
                // A boss saved before keeps reading: it only gets no second place.
                ex("b4", STRIKER_10001, exTagId = EX_TAG_TWO_TARGETS, target = Target.Boss),
            ),
        )
        val notAllowed = TacticReason.SECOND_TARGET_NOT_ALLOWED
        assertEquals(
            listOf(
                TacticError(notAllowed, "$party0/steps/0/blocks/0/secondTarget"),
                TacticError(notAllowed, "$party0/steps/0/blocks/1/secondTarget"),
                TacticError(notAllowed, "$party0/steps/0/blocks/2/secondTarget"),
                TacticError(notAllowed, "$party0/steps/0/blocks/3/secondTarget"),
                TacticError(notAllowed, "$party0/steps/0/blocks/4/secondTarget"),
                TacticError(TacticReason.SECOND_TARGET_SAME, "$party0/steps/0/blocks/5/secondTarget"),
            ),
            errors(
                withBlocks(
                    // No tag, a tag that takes one, then a first target that is no student, a second
                    // that is no student, a second with no first, and the same student twice.
                    ex("b1", STRIKER_10001, target = one, secondTarget = two),
                    ex("b2", STRIKER_10001, exTagId = EX_TAG_10001, target = one, secondTarget = two),
                    ex("b3", STRIKER_10001, exTagId = EX_TAG_TWO_TARGETS, target = Target.Boss, secondTarget = two),
                    ex("b4", STRIKER_10001, exTagId = EX_TAG_TWO_TARGETS, target = one, secondTarget = Target.Boss),
                    ex("b5", STRIKER_10001, exTagId = EX_TAG_TWO_TARGETS, secondTarget = two),
                    ex("b6", STRIKER_10001, exTagId = EX_TAG_TWO_TARGETS, target = one, secondTarget = one),
                ),
            ),
        )
        // The second student must exist; another student's tag is named once, as unknownExTag.
        assertEquals(
            listOf(
                TacticError(TacticReason.UNKNOWN_STUDENT, "$party0/steps/0/blocks/0/secondTarget/studentId"),
                TacticError(TacticReason.UNKNOWN_EX_TAG, "$party0/steps/0/blocks/1/exTagId"),
            ),
            errors(
                withBlocks(
                    ex(
                        "b1",
                        STRIKER_10001,
                        exTagId = EX_TAG_TWO_TARGETS,
                        target = one,
                        secondTarget = Target.Student(99999),
                    ),
                    ex("b2", SPECIAL_20001, exTagId = EX_TAG_TWO_TARGETS, target = one, secondTarget = two),
                ),
            ),
        )
    }

    @Test
    fun `the two forms of one student are one target, and a form switch keeps a saved pair valid`() {
        val pair =
            ex(
                "b1",
                FORM_TANKER,
                exTagId = EX_TAG_TWO_TARGETS,
                target = Target.Student(FORM_DEALER),
                secondTarget = Target.Student(FORM_TANKER),
            )
        // The tag is STRIKER_10001's in the made-up references, so the block is that student's.
        assertEquals(
            listOf(TacticError(TacticReason.SECOND_TARGET_SAME, "$party0/steps/0/blocks/0/secondTarget")),
            errors(withBlocks(pair.copy(studentId = STRIKER_10001))),
        )

        // Saved with one form as a target; the party then switches that member to the other form.
        fun saved(form: Int) =
            content(
                document =
                    document(
                        listOf(
                            party(
                                members = listOf(member(Slot.STRIKER1, STRIKER_10001), member(Slot.STRIKER2, form)),
                                startSkills = emptyList(),
                                steps =
                                    listOf(
                                        card(
                                            "s1",
                                            blocks =
                                                listOf(
                                                    pair.copy(
                                                        studentId = STRIKER_10001,
                                                        secondTarget = Target.Student(STRIKER_9001),
                                                    ),
                                                ),
                                        ),
                                    ),
                            ),
                        ),
                    ),
            )
        assertValid(saved(FORM_DEALER))
        assertValid(saved(FORM_TANKER))
    }

    @Test
    fun `a gimmick with the student target flag may name a member of its party`() {
        // party(): STRIKER_10001 and SPECIAL_20001; a special is a member too (spec 6.5-2).
        assertValid(
            withBlocks(
                gimmick("b1", RETREAT_GIMMICK),
                gimmick("b2", RETREAT_GIMMICK, Target.Student(STRIKER_10001)),
                gimmick("b3", RETREAT_GIMMICK, Target.Student(SPECIAL_20001)),
            ),
        )
    }

    @Test
    fun `a gimmick target is refused without the flag, of another kind, or for a non-member`() {
        assertEquals(
            listOf(
                TacticError(TacticReason.GIMMICK_TARGET_NOT_ALLOWED, "$party0/steps/0/blocks/0/target"),
                TacticError(TacticReason.GIMMICK_TARGET_NOT_ALLOWED, "$party0/steps/0/blocks/1/target"),
                TacticError(TacticReason.GIMMICK_TARGET_NOT_MEMBER, "$party0/steps/0/blocks/2/target/studentId"),
            ),
            errors(
                withBlocks(
                    gimmick("b1", COMMON_GIMMICK, Target.Student(STRIKER_10001)),
                    gimmick("b2", RETREAT_GIMMICK, Target.Boss),
                    // A student that exists but is not in this party.
                    gimmick("b3", RETREAT_GIMMICK, Target.Student(STRIKER_9001)),
                ),
            ),
        )
        // An unknown student is named once, as unknown.
        assertOnly(
            TacticReason.UNKNOWN_STUDENT,
            "$party0/steps/0/blocks/0/target/studentId",
            withBlocks(gimmick("b1", RETREAT_GIMMICK, Target.Student(99999))),
        )
    }

    @Test
    fun `the common block passes on any boss`() {
        assertValid(
            content(
                bossKey = BRAVO,
                terrain = Terrain.INDOOR,
                armorType = ArmorType.LIGHT,
                document =
                    document(
                        listOf(party(steps = listOf(card("s1", blocks = listOf(gimmick("b1", COMMON_GIMMICK)))))),
                    ),
            ),
        )
    }

    // ---- 6.5-3: start skills ----

    @Test
    fun `a start skill of another party's member is refused`() {
        val first = party()
        val second =
            party(
                members = listOf(member(Slot.STRIKER1, STRIKER_9001)),
                startSkills = listOf(STRIKER_10001, STRIKER_9001),
                steps = emptyList(),
            )
        assertOnly(
            TacticReason.START_SKILL_NOT_MEMBER,
            "$doc/parties/1/startSkills/0",
            content(document = document(listOf(first, second))),
        )
    }

    // ---- 6.5-4: boss, content, terrain, armor ----

    @Test
    fun `an unknown boss is refused and nothing else is checked against it`() {
        assertOnly(TacticReason.UNKNOWN_BOSS, "/tactic/bossKey", content(bossKey = "zulu"))
    }

    @Test
    fun `a boss key with a forbidden character is refused before any lookup`() {
        assertOnly(TacticReason.INVALID_TEXT, "/tactic/bossKey", content(bossKey = "al\u0000pha"))
    }

    @Test
    fun `the boss must support the content`() {
        assertOnly(
            TacticReason.CONTENT_NOT_FOR_BOSS,
            "/tactic/content",
            content(bossKey = BRAVO, content = Content.GRAND_ASSAULT, terrain = Terrain.INDOOR),
        )
    }

    @Test
    fun `the terrain must be one of the boss's`() {
        assertOnly(TacticReason.TERRAIN_NOT_FOR_BOSS, "/tactic/terrain", content(terrain = Terrain.INDOOR))
    }

    @Test
    fun `total assault needs the boss's main armor type, grand assault does not`() {
        assertOnly(TacticReason.ARMOR_TYPE_NOT_BOSS_ARMOR, "/tactic/armorType", content(armorType = ArmorType.LIGHT))
        assertValid(content(content = Content.GRAND_ASSAULT, armorType = ArmorType.LIGHT))
    }

    // ---- 6.5-5: difficulty ----

    @Test
    fun `the difficulty may equal the boss's highest and not go one above`() {
        assertValid(
            content(
                bossKey = BRAVO,
                terrain = Terrain.INDOOR,
                armorType = ArmorType.LIGHT,
                difficulty = Difficulty.LUNATIC,
            ),
        )
        assertValid(content(difficulty = Difficulty.TORMENT))
        assertOnly(TacticReason.DIFFICULTY_TOO_HIGH, "/tactic/difficulty", content(difficulty = Difficulty.LUNATIC))
    }

    @Test
    fun `the higher region counts, whichever region it is`() {
        // alpha: jp torment, global insane. charlie: jp insane, global torment.
        assertValid(content(bossKey = ALPHA, difficulty = Difficulty.TORMENT))
        assertValid(content(bossKey = CHARLIE, difficulty = Difficulty.TORMENT))
        assertOnly(
            TacticReason.DIFFICULTY_TOO_HIGH,
            "/tactic/difficulty",
            content(bossKey = CHARLIE, difficulty = Difficulty.LUNATIC),
        )
    }

    @Test
    fun `grand assault stops at torment even when the boss goes higher`() {
        val echo = content(bossKey = ECHO, content = Content.GRAND_ASSAULT)
        assertValid(echo.copy(difficulty = Difficulty.TORMENT))
        assertOnly(TacticReason.DIFFICULTY_TOO_HIGH, "/tactic/difficulty", echo.copy(difficulty = Difficulty.LUNATIC))
        assertValid(echo.copy(content = Content.TOTAL_ASSAULT, difficulty = Difficulty.LUNATIC))
    }

    @Test
    fun `a boss released in neither region takes no tactic`() {
        assertOnly(
            TacticReason.BOSS_NOT_RELEASED,
            "/tactic/difficulty",
            content(bossKey = DELTA, difficulty = Difficulty.NORMAL),
        )
    }

    // ---- 6.5-6 and 6.5-7: season and server tag ----

    @Test
    fun `the season must match the boss, content, terrain and the grand assault armor type`() {
        assertValid(content(seasonId = JP_TOTAL))
        assertOnly(
            TacticReason.SEASON_MISMATCH,
            "/tactic/seasonId",
            content(seasonId = JP_TOTAL, terrain = Terrain.STREET),
        )
        assertOnly(
            TacticReason.SEASON_MISMATCH,
            "/tactic/seasonId",
            content(seasonId = JP_TOTAL, content = Content.GRAND_ASSAULT),
        )

        val grand = content(content = Content.GRAND_ASSAULT, seasonId = GLOBAL_GRAND)
        assertValid(grand)
        assertValid(grand.copy(armorType = ArmorType.LIGHT))
        assertOnly(TacticReason.SEASON_MISMATCH, "/tactic/seasonId", grand.copy(armorType = ArmorType.SPECIAL))
        assertOnly(TacticReason.UNKNOWN_SEASON, "/tactic/seasonId", content(seasonId = 999))
    }

    @Test
    fun `the tag names the row that represents the merged season`() {
        assertValid(content(seasonId = JP_TOTAL))
        assertValid(content(seasonId = GLOBAL_TOTAL))
        // The global half of a merged season is refused, even though everything else matches.
        assertOnly(TacticReason.SEASON_NOT_REPRESENTATIVE, "/tactic/seasonId", content(seasonId = PAIRED_GLOBAL_TOTAL))
    }

    // ---- 6.5-8: numbers ----

    @ParameterizedTest
    @ValueSource(strings = ["0", "10", "10.5", "11", "11.000", "6.50", "6.500", "0E+40"])
    fun `costs in range pass`(value: String) {
        assertValid(withSteps(card("s1", timing = cost(value))))
    }

    @ParameterizedTest
    @ValueSource(strings = ["11.001", "11.5", "12", "6.5000", "-1", "1e40", "1e-40", "0E-50"])
    fun `costs out of range are refused`(value: String) {
        assertOnly(
            TacticReason.NUMBER_OUT_OF_RANGE,
            "$party0/steps/0/timing/value",
            withSteps(card("s1", timing = cost(value))),
        )
    }

    @Test
    fun `a starting HP may be 20 characters long without an exponent and not 21`() {
        fun bars(value: String) = withParty(party(startHp = StartHp(BigDecimal(value), BigDecimal("1"))))

        fun man(value: String) = withParty(party(startHp = StartHp(BigDecimal("1"), BigDecimal(value))))
        for ((hp, path) in listOf(::bars to "$party0/startHp/bars", ::man to "$party0/startHp/man")) {
            assertValid(hp("12345678901234567890"))
            assertValid(hp("1234567890123456.789"))
            assertOnly(TacticReason.NUMBER_OUT_OF_RANGE, path, hp("123456789012345678901"))
            assertOnly(TacticReason.NUMBER_OUT_OF_RANGE, path, hp("1e40"))
            assertOnly(TacticReason.NUMBER_OUT_OF_RANGE, path, hp("-0.5"))
            assertOnly(TacticReason.NUMBER_OUT_OF_RANGE, path, hp("1.2345"))
        }
    }

    @Test
    fun `a party with a student needs both starting HP numbers, an empty party none`() {
        assertValid(withParty(party(startHp = StartHp(BigDecimal("111"), BigDecimal("1000")))))
        for (hp in listOf(
            StartHp(BigDecimal("2.5"), null),
            StartHp(null, BigDecimal("3800.125")),
            StartHp(null, null),
            null,
        )) {
            assertOnly(TacticReason.START_HP_REQUIRED, "$party0/startHp", withParty(party(startHp = hp)))
        }
        assertValid(withParty(party(members = emptyList(), startSkills = emptyList(), startHp = null)))
        val found = errors(withParty(party(startHp = StartHp(BigDecimal("-1"), BigDecimal("-2")))))
        assertEquals(
            setOf(
                TacticError(TacticReason.NUMBER_OUT_OF_RANGE, "$party0/startHp/bars"),
                TacticError(TacticReason.NUMBER_OUT_OF_RANGE, "$party0/startHp/man"),
            ),
            found.toSet(),
        )
    }

    @Test
    fun `퍼펙트 적용 is not checked against the spec values`() {
        val members =
            listOf(
                member(Slot.STRIKER1, TacticTestData.STRIKER_10001, spec = spec(star = 1), perfect = true),
                member(Slot.SPECIAL1, TacticTestData.SPECIAL_20001, perfect = false),
            )
        assertValid(withParty(party(members = members)))
    }

    /**
     * The parser bounds a number token at 32 characters, not its exponent: `1e999999999` reads as
     * one BigDecimal with a billion digits in plain notation. It must be refused without building
     * that text (which ran out of memory).
     */
    @ParameterizedTest
    @ValueSource(strings = ["1e999999999", "1e-999999999", "-1e999999999", "1e2147483647", "1e-2147483647"])
    fun `a short number with a huge exponent is refused quickly`(value: String) {
        val timing = TacticJson.mapper.readValue("""{"type":"cost","value":$value}""", Timing::class.java)
        val number = TacticJson.mapper.readValue(value, BigDecimal::class.java)
        val tactic =
            withParty(
                party(
                    startHp = StartHp(number, null),
                    steps = listOf(card("s1", timing = timing)),
                ),
            )
        val found: List<TacticError> =
            assertTimeoutPreemptively(Duration.ofSeconds(5), ThrowingSupplier { errors(tactic) })
        assertTrue(TacticError(TacticReason.NUMBER_OUT_OF_RANGE, "$party0/startHp/bars") in found, "$found")
        assertTrue(TacticError(TacticReason.NUMBER_OUT_OF_RANGE, "$party0/steps/0/timing/value") in found, "$found")
    }

    // ---- 6.5-8: the game ranges of a member's spec (plan step 9, section 3.1, test 7) ----

    private fun withSpec(spec: MemberSpec) =
        withParty(party(members = listOf(member(Slot.STRIKER1, STRIKER_10001, spec = spec))))

    @ParameterizedTest
    @MethodSource("specRanges")
    fun `a spec value is accepted at both ends of its game range and refused one past either`(range: SpecRange) {
        val path = "$party0/members/0/spec/${range.path}"
        assertValid(withSpec(range.make(range.min)))
        assertValid(withSpec(range.make(range.max)))
        assertOnly(TacticReason.NUMBER_OUT_OF_RANGE, path, withSpec(range.make(range.min - 1)))
        assertOnly(TacticReason.NUMBER_OUT_OF_RANGE, path, withSpec(range.make(range.max + 1)))
    }

    @Test
    fun `the ranges are the plan's table, every spec value is checked and each error is named`() {
        // Every item of the spec in one member, each one past its range: one error each.
        val tactic =
            withSpec(
                spec(
                    level = 91,
                    star = 0,
                    weaponStar = 5,
                    weaponLevel = 61,
                    skills = SkillLevels(6, 11, 0, -1),
                    equipmentTiers = listOf(1, 11, 0),
                    uniqueItemTier = 3,
                    bondRank = 101,
                    potential = Potential(26, -1, 26),
                ),
            )
        val spec = "$party0/members/0/spec"
        assertEquals(
            listOf(
                "level",
                "star",
                "weaponStar",
                "weaponLevel",
                "uniqueItemTier",
                "bondRank",
                "skills/ex",
                "skills/basic",
                "skills/enhanced",
                "skills/sub",
                "potential/maxHp",
                "potential/attack",
                "potential/healing",
                "equipmentTiers/1",
                "equipmentTiers/2",
            ).map { TacticError(TacticReason.NUMBER_OUT_OF_RANGE, "$spec/$it") },
            errors(tactic),
        )
    }

    @Test
    fun `three equipment slots save and a fourth is refused`() {
        assertValid(withSpec(spec(equipmentTiers = listOf(10, 10, 10))))
        assertOnly(
            TacticReason.TOO_MANY,
            "$party0/members/0/spec/equipmentTiers",
            withSpec(spec(equipmentTiers = listOf(1, 1, 1, 1))),
        )
    }

    @Test
    fun `score and clear time are free text on one line`() {
        assertValid(content(score = "4006+", clearTime = "약 3분"))
        assertValid(content(score = "-1", clearTime = ""))
        assertValid(content(score = "가".repeat(TacticLimits.SCORE), clearTime = "가".repeat(TacticLimits.CLEAR_TIME)))
        assertOnly(TacticReason.TOO_LONG, "/tactic/score", content(score = "가".repeat(TacticLimits.SCORE + 1)))
        assertOnly(
            TacticReason.TOO_LONG,
            "/tactic/clearTime",
            content(clearTime = "가".repeat(TacticLimits.CLEAR_TIME + 1)),
        )
        assertOnly(TacticReason.INVALID_TEXT, "/tactic/score", content(score = "4006\n+"))
        assertOnly(TacticReason.INVALID_TEXT, "/tactic/clearTime", content(clearTime = "03:05\t250"))
    }

    // ---- 6.5-8: text ----

    @Test
    fun `lengths count code points`() {
        assertValid(content(title = "👍".repeat(TacticLimits.TITLE)))
        assertOnly(TacticReason.TOO_LONG, "/tactic/title", content(title = "👍".repeat(TacticLimits.TITLE + 1)))
        assertOnly(TacticReason.TOO_LONG, "/tactic/title", content(title = "가".repeat(TacticLimits.TITLE + 1)))
    }

    @Test
    fun `every field has its length limit`() {
        val over = { limit: Int -> "a".repeat(limit + 1) }
        assertOnly(TacticReason.TOO_LONG, "/tactic/description", content(description = over(TacticLimits.DESCRIPTION)))
        assertOnly(TacticReason.TOO_LONG, "$party0/name", withParty(party(name = over(TacticLimits.PARTY_NAME))))
        assertOnly(
            TacticReason.TOO_LONG,
            "$party0/clearTime",
            withParty(party().copy(clearTime = over(TacticLimits.CLEAR_TIME))),
        )
        assertValid(withParty(party().copy(clearTime = "a".repeat(TacticLimits.CLEAR_TIME))))
        assertOnly(TacticReason.TOO_LONG, "$party0/steps/0/memo", withSteps(card("s1", memo = over(TacticLimits.MEMO))))
        assertOnly(TacticReason.TOO_LONG, "$party0/steps/0/label", withSteps(divider("s1", over(TacticLimits.LABEL))))
        assertOnly(
            TacticReason.TOO_LONG,
            "$party0/steps/0/blocks/0/variant",
            withBlocks(ex("b1", variant = over(TacticLimits.VARIANT))),
        )
        assertOnly(
            TacticReason.TOO_LONG,
            "$party0/steps/0/blocks/0/label",
            withBlocks(Block.Custom("b1", over(TacticLimits.LABEL))),
        )
        assertOnly(
            TacticReason.TOO_LONG,
            "$party0/steps/0/blocks/0/target/label",
            withBlocks(ex("b1", target = Target.Custom(over(TacticLimits.LABEL)))),
        )
        val longUrl = "https://example.com/" + "a".repeat(TacticLimits.VIDEO_URL - 20)
        assertValid(content(videoUrl = longUrl))
        assertOnly(TacticReason.TOO_LONG, "/tactic/videoUrl", content(videoUrl = longUrl + "a"))
    }

    @Test
    fun `U+0000 and unpaired surrogates are refused in every text`() {
        assertOnly(TacticReason.INVALID_TEXT, "/tactic/title", content(title = "a\u0000b"))
        assertOnly(TacticReason.INVALID_TEXT, "/tactic/description", content(description = "a\ud800b"))
        assertOnly(TacticReason.INVALID_TEXT, "$party0/steps/0/memo", withSteps(card("s1", memo = "\udc00")))
        assertOnly(TacticReason.INVALID_TEXT, "$party0/steps/0/memo", withSteps(card("s1", memo = "end\ud83d")))
        assertValid(withSteps(card("s1", memo = "👍")))
    }

    @Test
    fun `one-line fields refuse control characters and multi-line fields take line feeds and tabs`() {
        assertOnly(TacticReason.INVALID_TEXT, "/tactic/title", content(title = "a\nb"))
        assertOnly(TacticReason.INVALID_TEXT, "/tactic/title", content(title = "a\tb"))
        assertOnly(TacticReason.INVALID_TEXT, "$party0/name", withParty(party(name = "a\u0007")))
        assertOnly(TacticReason.INVALID_TEXT, "$party0/clearTime", withParty(party().copy(clearTime = "1:39\n.966")))
        assertValid(withSteps(card("s1", memo = "line\nnext\tcol")))
        assertValid(content(description = "line\nnext\tcol"))
        assertOnly(TacticReason.INVALID_TEXT, "$party0/steps/0/memo", withSteps(card("s1", memo = "bell\u0007")))
        assertOnly(TacticReason.INVALID_TEXT, "/tactic/description", content(description = "cr\r"))
    }

    @ParameterizedTest
    @ValueSource(
        strings = [
            "https://www.youtube.com/watch?v=example",
            "http://example.com",
            "HTTPS://EXAMPLE.COM/x",
            "https://한글.kr/v",
            "https://xn--bj0bj06e.kr/v",
            "https://my_site.example.com/v",
            "https://user@my_site.example.com:8443/v",
        ],
    )
    fun `http and https video addresses pass`(url: String) {
        assertValid(content(videoUrl = url))
    }

    @ParameterizedTest
    @ValueSource(
        strings = [
            "javascript:alert(1)", "ftp://example.com/a", "https://", "not a url", "//example.com", "",
            "http://:80/v", "https://user@/v", "https://user@:8443/v",
        ],
    )
    fun `other video addresses are refused`(url: String) {
        assertOnly(TacticReason.INVALID_VIDEO_URL, "/tactic/videoUrl", content(videoUrl = url))
    }

    // ---- 6.5-8: counts and size ----

    @Test
    fun `parties, steps, blocks and equipment tiers have their counts`() {
        assertValid(content(document = document(List(TacticLimits.PARTIES) { emptyParty() })))
        assertOnly(
            TacticReason.TOO_MANY,
            "$doc/parties",
            content(
                document =
                    document(
                        List(TacticLimits.PARTIES + 1) {
                            emptyParty()
                        },
                    ),
            ),
        )

        val steps = { n: Int -> withParty(party(steps = List(n) { divider("s$it") })) }
        assertValid(steps(TacticLimits.STEPS_PER_PARTY))
        assertOnly(TacticReason.TOO_MANY, "$party0/steps", steps(TacticLimits.STEPS_PER_PARTY + 1))

        // Copy blocks count as the other blocks do (spec 6.3 "사본 블록").
        val blocks = { n: Int ->
            withBlocks(
                *Array(n) {
                    if (it % 2 ==
                        0
                    ) {
                        ex("b$it")
                    } else {
                        Block.Copy("b$it", STRIKER_10001, null)
                    }
                },
            )
        }
        assertValid(blocks(TacticLimits.BLOCKS_PER_CARD))
        assertOnly(TacticReason.TOO_MANY, "$party0/steps/0/blocks", blocks(TacticLimits.BLOCKS_PER_CARD + 1))

        val tiers = { n: Int ->
            withParty(
                party(
                    members = listOf(member(Slot.STRIKER1, STRIKER_10001, spec = spec(equipmentTiers = List(n) { 1 }))),
                ),
            )
        }
        assertValid(tiers(TacticLimits.EQUIPMENT_TIERS))
        assertOnly(
            TacticReason.TOO_MANY,
            "$party0/members/0/spec/equipmentTiers",
            tiers(TacticLimits.EQUIPMENT_TIERS + 1),
        )
    }

    @Test
    fun `the document size is measured in the shape jsonb gives back`() {
        // Short dividers up to the counts: jsonb puts six spaces into each, so the stored text is
        // longer than the mapper's. Find a label length where the mapper's text fits and jsonb's does not.
        val tactic =
            (0..20)
                .map { length ->
                    val parties =
                        List(TacticLimits.PARTIES) { p ->
                            party(
                                members = emptyList(),
                                steps =
                                    List(TacticLimits.STEPS_PER_PARTY) { s ->
                                        divider(
                                            (
                                                p *
                                                    TacticLimits.STEPS_PER_PARTY +
                                                    s
                                            ).toString(36),
                                            "x".repeat(length),
                                        )
                                    },
                            )
                        }
                    content(document = document(parties))
                }.first { tactic ->
                    val written = TacticJson.mapper.writeValueAsString(tactic.document).length
                    val stored = TacticJson.storedLength(TacticJson.mapper.valueToTree(tactic.document))
                    written <= TacticLimits.DOCUMENT_LENGTH && stored > TacticLimits.DOCUMENT_LENGTH
                }
        assertOnly(TacticReason.TOO_LARGE, doc, tactic)
    }

    // ---- 6.5-9: IDs ----

    @ParameterizedTest
    @ValueSource(strings = ["a", "0123456789abcdef0123456789abcdef0123", "123e4567-e89b-12d3-a456-426614174000"])
    fun `IDs of 1 to 36 lowercase letters, digits and hyphens pass`(id: String) {
        assertValid(withSteps(card(id), divider("other")))
    }

    @ParameterizedTest
    @ValueSource(strings = ["", "0123456789abcdef0123456789abcdef01234", "Abc", "a_b", "a b", "한"])
    fun `other IDs are refused, on steps and on blocks`(id: String) {
        assertOnly(TacticReason.INVALID_ID, "$party0/steps/0/id", withSteps(card(id)))
        assertOnly(TacticReason.INVALID_ID, "$party0/steps/0/blocks/0/id", withBlocks(ex(id)))
    }

    @Test
    fun `an ID may not repeat across steps and blocks of the whole document`() {
        assertOnly(
            TacticReason.DUPLICATE_ID,
            "$party0/steps/0/blocks/0/id",
            withSteps(card("x", blocks = listOf(ex("x")))),
        )
        val first = party(steps = listOf(card("s1")))
        val second =
            party(
                members = listOf(member(Slot.STRIKER1, STRIKER_9001)),
                startSkills = emptyList(),
                steps = listOf(divider("s1")),
            )
        assertOnly(
            TacticReason.DUPLICATE_ID,
            "$doc/parties/1/steps/0/id",
            content(document = document(listOf(first, second))),
        )
    }

    // ---- 6.5-12 ----

    @Test
    fun `a slot may not repeat in one party`() {
        val tactic =
            withParty(
                party(members = listOf(member(Slot.STRIKER1, STRIKER_10001), member(Slot.STRIKER1, STRIKER_9001))),
            )
        assertOnly(TacticReason.DUPLICATE_SLOT, "$party0/members/1/slot", tactic)
    }

    @ParameterizedTest
    @ValueSource(strings = ["3:30.000", "03:60.000", "03:30.00", "03:30.0000", "03:30", "aa:bb.ccc", "03:30.000\n"])
    fun `a remaining time must be mm_ss_SSS`(value: String) {
        assertOnly(
            TacticReason.INVALID_TIME_REMAINING,
            "$party0/steps/0/timing/value",
            withSteps(card("s1", timing = Timing.TimeRemaining(value))),
        )
    }

    @ParameterizedTest
    @ValueSource(strings = ["03:30.000", "00:00.000", "99:59.999"])
    fun `remaining times in the format pass`(value: String) {
        assertValid(withSteps(card("s1", timing = Timing.TimeRemaining(value))))
    }

    // ---- the publish condition ----

    @ParameterizedTest
    @EnumSource(Visibility::class, names = ["LINK", "PUBLIC"])
    fun `a shared tactic needs a title and a party with a student`(visibility: Visibility) {
        assertOnly(TacticReason.PUBLISH_CONDITION_UNMET, "/tactic/title", content(title = ""), visibility)
        assertOnly(TacticReason.PUBLISH_CONDITION_UNMET, "/tactic/title", content(title = "  "), visibility)
        assertOnly(
            TacticReason.PUBLISH_CONDITION_UNMET,
            "$doc/parties",
            content(document = document(listOf(emptyParty(), emptyParty()))),
            visibility,
        )
        assertValid(content(document = document(listOf(emptyParty(), party()))), visibility)
    }

    @Test
    fun `a private tactic needs neither`() {
        assertValid(content(title = "", document = document(emptyList())), Visibility.PRIVATE)
    }

    @Test
    fun `the timings without a value pass, the two of step 8 among them`() {
        for (timing in listOf(Timing.Auto, Timing.Immediate, Timing.None)) {
            assertValid(withSteps(card("s1", timing = timing)))
        }
    }

    // ---- the unique item (spec 6.5-2) ----

    @Test
    fun `a unique item tier is refused for a student without a unique item`() {
        assertValid(withSpec(spec(uniqueItemTier = 2)))
        val tactic =
            withParty(
                party(
                    members =
                        listOf(
                            member(Slot.STRIKER1, STRIKER_10001, spec = spec(uniqueItemTier = 1)),
                            member(Slot.SPECIAL1, SPECIAL_20001, spec = spec(uniqueItemTier = 2, star = 5)),
                        ),
                ),
            )
        assertOnly(TacticReason.NO_UNIQUE_ITEM, "$party0/members/1/spec/uniqueItemTier", tactic)
    }

    @Test
    fun `an unknown student with a unique item tier is only an unknown student`() {
        val tactic =
            withParty(
                party(
                    members = listOf(member(Slot.STRIKER1, 77777, spec = spec(uniqueItemTier = 1))),
                    startSkills = emptyList(),
                ),
            )
        assertOnly(TacticReason.UNKNOWN_STUDENT, "$party0/members/0/studentId", tactic)
    }

    // ---- the two forms of one student (spec 6.5) ----

    private fun forms(vararg parties: List<Pair<Int, Boolean>>) =
        content(
            document =
                document(
                    parties.map { members ->
                        party(
                            members =
                                members.mapIndexed { i, (id, assist) ->
                                    member(Slot.entries[i], id, assist = assist)
                                },
                            startSkills = emptyList(),
                            steps = emptyList(),
                        )
                    },
                ),
        )

    @Test
    fun `the two forms of one student cannot be in one party`() {
        assertOnly(
            TacticReason.STUDENT_TWICE_IN_PARTY,
            "$party0/members/1/studentId",
            forms(listOf(FORM_TANKER to false, FORM_DEALER to false)),
        )
        // Nor as the assist beside the other form.
        assertOnly(
            TacticReason.STUDENT_TWICE_IN_PARTY,
            "$party0/members/1/studentId",
            forms(listOf(FORM_DEALER to false, FORM_TANKER to true)),
        )
    }

    @Test
    fun `the two forms of one student cannot be own students of two parties, but one may be the assist`() {
        assertOnly(
            TacticReason.STUDENT_IN_TWO_PARTIES,
            "$doc/parties/1/members/0/studentId",
            forms(listOf(FORM_TANKER to false), listOf(FORM_DEALER to false)),
        )
        assertValid(forms(listOf(FORM_TANKER to false), listOf(FORM_DEALER to true)))
        // Students that are not linked are still told apart.
        assertValid(forms(listOf(FORM_TANKER to false, STRIKER_10001 to false), listOf(STRIKER_9001 to false)))
    }

    // ---- the composition rules (plan step 8, section 3.5; test 4) ----

    @ParameterizedTest(name = "{0}")
    @MethodSource("compositionCases")
    fun `the composition rules refuse what the shared cases refuse, in any visibility`(case: CompositionCase) {
        for (visibility in Visibility.entries) {
            // The shared cases are about the composition alone: 시작 체력 is filled in (Q17).
            val hp = StartHp(BigDecimal("111"), BigDecimal("1000"))
            val document = case.document.copy(parties = case.document.parties.map { it.copy(startHp = hp) })
            val result = validator.validateSave(content(document = document), visibility)
            assertEquals(case.errors.toSet(), result.toSet(), "$visibility")
            assertEquals(case.errors.size, result.size, "$visibility: an error came twice")
        }
    }

    @Test
    fun `the shared cases' links are the links of the students the validator knows`() {
        // The screen's test pairs the forms by the file's links, these tests by FakeReferences.
        val links = CompositionRuleCases.links
        assertEquals(mapOf(FORM_TANKER to FORM_DEALER), links)
        links.forEach { (id, linked) ->
            assertEquals(linked, FakeReferences.students(setOf(id))[id]?.linkedStudentId)
        }
    }

    @Test
    fun `the shared cases cover every composition reason`() {
        val reasons = compositionCases().flatMap { it.errors }.map { it.reason }.toSet()
        assertEquals(
            setOf(
                TacticReason.MULTIPLE_ASSISTS,
                TacticReason.STUDENT_TWICE_IN_PARTY,
                TacticReason.STUDENT_IN_TWO_PARTIES,
                TacticReason.TOO_MANY_START_SKILLS,
                TacticReason.DUPLICATE_START_SKILL,
            ),
            reasons,
        )
    }

    @Test
    fun `a start skill outside the party is refused once even when it repeats`() {
        val tactic =
            withParty(party(startSkills = listOf(SPECIAL_20002, SPECIAL_20002)))
        assertEquals(
            setOf(
                TacticError(TacticReason.START_SKILL_NOT_MEMBER, "$party0/startSkills/0"),
                TacticError(TacticReason.START_SKILL_NOT_MEMBER, "$party0/startSkills/1"),
                TacticError(TacticReason.DUPLICATE_START_SKILL, "$party0/startSkills/1"),
            ),
            errors(tactic).toSet(),
        )
    }

    // ---- collecting ----

    @Test
    fun `all errors come together`() {
        val tactic =
            content(
                title = "a".repeat(TacticLimits.TITLE + 1),
                terrain = Terrain.INDOOR,
                score = "a".repeat(TacticLimits.SCORE + 1),
                document =
                    document(
                        listOf(party(steps = listOf(card("Bad", blocks = listOf(ex("b1", studentId = 99999)))))),
                        schemaVersion = 1,
                    ),
            )
        assertEquals(
            setOf(
                TacticError(TacticReason.TOO_LONG, "/tactic/title"),
                TacticError(TacticReason.TOO_LONG, "/tactic/score"),
                TacticError(TacticReason.TERRAIN_NOT_FOR_BOSS, "/tactic/terrain"),
                TacticError(TacticReason.UNSUPPORTED_SCHEMA_VERSION, "$doc/schemaVersion"),
                TacticError(TacticReason.INVALID_ID, "$party0/steps/0/id"),
                TacticError(TacticReason.UNKNOWN_STUDENT, "$party0/steps/0/blocks/0/studentId"),
            ),
            errors(tactic).toSet(),
        )
    }

    @Test
    fun `at most 100 errors are given`() {
        val cards =
            List(
                5,
            ) { c -> card("s$c", blocks = List(TacticLimits.BLOCKS_PER_CARD) { b -> ex("b$c-$b", studentId = 99999) }) }
        val found = errors(withParty(party(steps = cards)))
        assertEquals(TacticLimits.ERRORS, found.size)
        assertTrue(found.all { it.reason == TacticReason.UNKNOWN_STUDENT })
    }

    // ---- create ----

    @Test
    fun `create checks the boss conditions at the root of its body`() {
        val ok =
            CreateTacticRequest(ALPHA, Content.TOTAL_ASSAULT, Terrain.OUTDOOR, ArmorType.HEAVY, Difficulty.INSANE, null)
        assertEquals(emptyList(), validator.validateCreate(ok))
        assertEquals(
            listOf(
                TacticError(TacticReason.TERRAIN_NOT_FOR_BOSS, "/terrain"),
                TacticError(TacticReason.ARMOR_TYPE_NOT_BOSS_ARMOR, "/armorType"),
                TacticError(TacticReason.DIFFICULTY_TOO_HIGH, "/difficulty"),
            ),
            validator.validateCreate(
                ok.copy(terrain = Terrain.INDOOR, armorType = ArmorType.LIGHT, difficulty = Difficulty.LUNATIC),
            ),
        )
        assertEquals(
            listOf(TacticError(TacticReason.UNKNOWN_BOSS, "/bossKey")),
            validator.validateCreate(ok.copy(bossKey = "zulu")),
        )
        assertEquals(emptyList(), validator.validateCreate(ok.copy(title = "가".repeat(TacticLimits.TITLE))))
        assertEquals(
            listOf(TacticError(TacticReason.TOO_LONG, "/title")),
            validator.validateCreate(ok.copy(title = "가".repeat(TacticLimits.TITLE + 1))),
        )
    }

    /** One spec value at [path] under the member's spec, its range and a spec holding a value there. */
    class SpecRange(
        val path: String,
        val min: Int,
        val max: Int,
        val make: (Int) -> MemberSpec,
    ) {
        override fun toString() = "$path $min..$max"
    }

    private companion object {
        @JvmStatic
        fun compositionCases(): List<CompositionCase> = CompositionRuleCases.all

        /**
         * The table of plan step 9, section 3.1, written out rather than read from [TacticLimits]:
         * a constant moved by one fails here as well as in TacticLimitsFileTest.
         */
        @JvmStatic
        fun specRanges(): List<SpecRange> =
            listOf(
                SpecRange("level", 1, 90) { spec(level = it) },
                SpecRange("star", 1, 5) { spec(star = it) },
                SpecRange("weaponStar", 1, 4) { spec(weaponStar = it) },
                SpecRange("weaponLevel", 1, 60) { spec(weaponLevel = it) },
                SpecRange("skills/ex", 1, 5) { spec(skills = SkillLevels(it, null, null, null)) },
                SpecRange("skills/basic", 1, 10) { spec(skills = SkillLevels(null, it, null, null)) },
                SpecRange("skills/enhanced", 1, 10) { spec(skills = SkillLevels(null, null, it, null)) },
                SpecRange("skills/sub", 1, 10) { spec(skills = SkillLevels(null, null, null, it)) },
                SpecRange("equipmentTiers/0", 1, 10) { spec(equipmentTiers = listOf(it)) },
                SpecRange("equipmentTiers/2", 1, 10) { spec(equipmentTiers = listOf(1, 1, it)) },
                SpecRange("uniqueItemTier", 1, 2) { spec(uniqueItemTier = it) },
                SpecRange("bondRank", 1, 100) { spec(bondRank = it) },
                SpecRange("potential/maxHp", 0, 25) { spec(potential = Potential(it, null, null)) },
                SpecRange("potential/attack", 0, 25) { spec(potential = Potential(null, it, null)) },
                SpecRange("potential/healing", 0, 25) { spec(potential = Potential(null, null, it)) },
            )

        /** jp insane, global torment: the reverse of alpha. */
        const val CHARLIE = "charlie"

        /** Both contents, lunatic in both regions, heavy, outdoor. */
        const val ECHO = "echo"

        /** Released in neither region. */
        const val DELTA = "delta"

        const val JP_TOTAL = 1L
        const val GLOBAL_GRAND = 2L
        const val GLOBAL_TOTAL = 3L

        /** A global row paired with [JP_TOTAL]. */
        const val PAIRED_GLOBAL_TOTAL = 4L
    }

    private object FakeReferences : TacticReferences {
        private val students =
            listOf(
                StudentReference(STRIKER_9001, false, null),
                StudentReference(STRIKER_10001, true, null),
                StudentReference(TacticTestData.SAME_NAME_TANKER, false, null),
                StudentReference(TacticTestData.SAME_NAME_DEALER, false, null),
                StudentReference(SPECIAL_20001, false, null),
                StudentReference(SPECIAL_20002, false, null),
                // A link on one form alone still pairs the two.
                StudentReference(FORM_TANKER, false, FORM_DEALER),
                StudentReference(FORM_DEALER, false, null),
            ).associateBy { it.id }

        private val gimmicks =
            listOf(
                GimmickReference(COMMON_GIMMICK, null, studentTarget = false),
                GimmickReference(ALPHA_GIMMICK, ALPHA, studentTarget = false),
                GimmickReference(BRAVO_GIMMICK, BRAVO, studentTarget = false),
                GimmickReference(RETREAT_GIMMICK, null, studentTarget = true),
            ).associateBy { it.id }

        private fun boss(
            key: String,
            grand: Boolean,
            armor: ArmorType,
            jp: Difficulty?,
            global: Difficulty?,
            vararg terrains: Terrain,
        ) = BossReference(key, true, grand, armor, jp, global, terrains.toSet())

        private val bosses =
            listOf(
                boss(
                    ALPHA,
                    true,
                    ArmorType.HEAVY,
                    Difficulty.TORMENT,
                    Difficulty.INSANE,
                    Terrain.STREET,
                    Terrain.OUTDOOR,
                ),
                boss(BRAVO, false, ArmorType.LIGHT, Difficulty.LUNATIC, Difficulty.LUNATIC, Terrain.INDOOR),
                boss(CHARLIE, true, ArmorType.HEAVY, Difficulty.INSANE, Difficulty.TORMENT, Terrain.OUTDOOR),
                boss(ECHO, true, ArmorType.HEAVY, Difficulty.LUNATIC, Difficulty.LUNATIC, Terrain.OUTDOOR),
                boss(DELTA, true, ArmorType.HEAVY, null, null, Terrain.OUTDOOR),
            ).associateBy { it.key }

        private val seasons =
            listOf(
                SeasonReference(JP_TOTAL, true, Content.TOTAL_ASSAULT, ALPHA, Terrain.OUTDOOR, emptySet()),
                SeasonReference(
                    GLOBAL_GRAND,
                    true,
                    Content.GRAND_ASSAULT,
                    ALPHA,
                    Terrain.OUTDOOR,
                    setOf(ArmorType.HEAVY, ArmorType.LIGHT),
                ),
                SeasonReference(GLOBAL_TOTAL, true, Content.TOTAL_ASSAULT, ALPHA, Terrain.OUTDOOR, emptySet()),
                SeasonReference(PAIRED_GLOBAL_TOTAL, false, Content.TOTAL_ASSAULT, ALPHA, Terrain.OUTDOOR, emptySet()),
            ).associateBy { it.id }

        override fun students(ids: Set<Int>): Map<Int, StudentReference> = students.filterKeys { it in ids }

        override fun gimmicks(ids: Set<Long>): Map<Long, GimmickReference> = gimmicks.filterKeys { it in ids }

        override fun exTags(ids: Set<Long>): Map<Long, ExTagReference> = exTags.filterKeys { it in ids }

        override fun boss(key: String): BossReference? = bosses[key]

        private val exTags =
            listOf(
                ExTagReference(EX_TAG_10001, STRIKER_10001, 1),
                ExTagReference(EX_TAG_10001_OFF, STRIKER_10001, 1),
                ExTagReference(EX_TAG_20001, SPECIAL_20001, 1),
                ExTagReference(EX_TAG_TWO_TARGETS, STRIKER_10001, 2),
            ).associateBy { it.id }

        override fun season(id: Long): SeasonReference? = seasons[id]
    }
}
