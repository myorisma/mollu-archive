package mollu.archive.tactic

import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_TERRAINS
import mollu.archive.jooq.tables.references.GIMMICKS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.SEASON_ARMOR_TYPES
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.STUDENT_EX_TAGS
import org.jooq.DSLContext
import java.time.OffsetDateTime
import java.time.ZoneOffset

/**
 * The base data of the tactic tests (plan step 6, section 9, common), written in SQL as manual
 * rows. Expects empty base data and gimmick tables ([TacticDbTest] truncates them first).
 *
 * The spec 6.3 example is saved on a tactic for boss [ALPHA], total assault, outdoor, heavy,
 * insane, with no server tag and no season. Its gimmick 32 belongs to [ALPHA]; 33 to [BRAVO]. Three
 * EX step tags (41 to 43) belong to two students; 42 is switched off.
 */
object TacticTestData {
    const val STRIKER_9001 = 9001
    const val STRIKER_10001 = 10001
    const val SPECIAL_20001 = 20001
    const val SPECIAL_20002 = 20002

    /** Two strikers with one name, told apart by their tactic roles (spec 6.2). */
    const val SAME_NAME_TANKER = 10002
    const val SAME_NAME_DEALER = 10003

    /**
     * Two forms of one student, linked to each other (spec 6.5): not in [STUDENT_ROWS], so the
     * composition cases shared with the screen do not see them. A test adds them with [insertForms].
     */
    const val FORM_TANKER = 10098
    const val FORM_DEALER = 10099

    /** The name [SAME_NAME_TANKER] and [SAME_NAME_DEALER] share. */
    const val SAME_NAME = "동명학생(무장)"

    /** A student row of the tests: `role` and `tacticRole` are the column codes. */
    data class Student(
        val id: Int,
        val name: String,
        val role: String,
        val tacticRole: String?,
        /** Only a student with a unique item may have a `uniqueItemTier` (spec 6.5). */
        val hasUniqueItem: Boolean = false,
    )

    /**
     * Every student of the tests, the ones the test documents (`src/test/resources/tactic/`) use
     * included. Step 7's e2e seed (`web/e2e/tactics.ts`) writes the same rows; keep the two alike.
     */
    val STUDENT_ROWS: List<Student> =
        listOf(
            Student(STRIKER_9001, "학생$STRIKER_9001", "striker", null),
            Student(STRIKER_10001, "학생$STRIKER_10001", "striker", "dealer", hasUniqueItem = true),
            Student(SAME_NAME_TANKER, SAME_NAME, "striker", "tanker"),
            Student(SAME_NAME_DEALER, SAME_NAME, "striker", "dealer"),
            Student(SPECIAL_20001, "학생$SPECIAL_20001", "special", "supporter"),
            Student(SPECIAL_20002, "학생$SPECIAL_20002", "special", "healer"),
        )

    /** Total and grand assault; heavy (sub light); street and outdoor; jp torment, global insane. */
    const val ALPHA = "alpha"

    /** Total assault only; light; indoor; lunatic in both regions. */
    const val BRAVO = "bravo"

    /** Common block (no boss), not a player action. */
    const val COMMON_GIMMICK = 31L

    /** [ALPHA]'s, a player action, switched off. */
    const val ALPHA_GIMMICK = 32L

    /** [BRAVO]'s. */
    const val BRAVO_GIMMICK = 33L

    /** Common block with the student target flag (퇴각, spec 6.2), not a player action. */
    const val RETREAT_GIMMICK = 34L

    /** [STRIKER_10001]'s EX step tag "1충전" (charge 1), enabled. */
    const val EX_TAG_10001 = 41L

    /** [STRIKER_10001]'s tag "꺼진 태그" (other), switched off. */
    const val EX_TAG_10001_OFF = 42L

    /** [SPECIAL_20001]'s tag "모드 진입" (mode, on), enabled. */
    const val EX_TAG_20001 = 43L

    /** [STRIKER_10001]'s tag of `target_count` 2; only the validator's made-up references have it. */
    const val EX_TAG_TWO_TARGETS = 44L

    private val at: OffsetDateTime = OffsetDateTime.of(2026, 1, 1, 0, 0, 0, 0, ZoneOffset.UTC)

    /** The seasons' numbers: `seasons.id` is `generated always`, so they come back from the insert. */
    data class Seasons(
        val jpTotalAssault: Long,
        val globalGrandAssault: Long,
        /** The global half of [jpTotalAssault]'s merged season: not a season tag of its own (spec 6.5-6). */
        val pairedGlobalTotalAssault: Long,
    )

    fun insert(dsl: DSLContext): Seasons {
        STUDENT_ROWS.forEach { insertStudent(dsl, it) }

        insertBoss(
            dsl,
            ALPHA,
            grandAssault = true,
            armor = "heavy",
            subArmor = "light",
            jp = "torment",
            global = "insane",
        )
        insertBoss(
            dsl,
            BRAVO,
            grandAssault = false,
            armor = "light",
            subArmor = null,
            jp = "lunatic",
            global = "lunatic",
        )
        insertTerrain(dsl, ALPHA, "street")
        insertTerrain(dsl, ALPHA, "outdoor")
        insertTerrain(dsl, BRAVO, "indoor")

        val jpTotalAssault = insertSeason(dsl, "jp", "total_assault", "T1", ALPHA, "outdoor")
        val globalGrandAssault = insertSeason(dsl, "global", "grand_assault", "G1", ALPHA, "outdoor")
        insertSeasonArmor(dsl, globalGrandAssault, "heavy")
        insertSeasonArmor(dsl, globalGrandAssault, "light")
        val pairedGlobalTotalAssault = insertSeason(dsl, "global", "total_assault", "1", ALPHA, "outdoor")
        dsl
            .update(SEASONS)
            .set(SEASONS.JP_SEASON_ID, jpTotalAssault)
            .where(SEASONS.ID.eq(pairedGlobalTotalAssault))
            .execute()

        insertGimmick(dsl, COMMON_GIMMICK, boss = null, category = null, playerAction = false, active = true)
        insertGimmick(dsl, ALPHA_GIMMICK, boss = ALPHA, category = "groggy_gauge", playerAction = true, active = false)
        insertGimmick(dsl, BRAVO_GIMMICK, boss = BRAVO, category = "hp_phase", playerAction = false, active = true)
        insertGimmick(
            dsl,
            RETREAT_GIMMICK,
            boss = null,
            category = null,
            playerAction = false,
            active = true,
            studentTarget = true,
        )

        insertExTag(dsl, EX_TAG_10001, STRIKER_10001, "1충전", "charge", number = 1, mode = null, enabled = true)
        insertExTag(dsl, EX_TAG_10001_OFF, STRIKER_10001, "꺼진 태그", "other", number = null, mode = null, enabled = false)
        insertExTag(dsl, EX_TAG_20001, SPECIAL_20001, "모드 진입", "mode", number = null, mode = "on", enabled = true)

        return Seasons(jpTotalAssault, globalGrandAssault, pairedGlobalTotalAssault)
    }

    /** [FORM_TANKER] and [FORM_DEALER], each pointing at the other. */
    fun insertForms(dsl: DSLContext) {
        insertStudent(dsl, Student(FORM_TANKER, "폼학생(무장)", "striker", "tanker"))
        insertStudent(dsl, Student(FORM_DEALER, "폼학생(무장)", "striker", "dealer"))
        dsl
            .update(STUDENTS)
            .set(STUDENTS.LINKED_STUDENT_ID, FORM_DEALER)
            .where(STUDENTS.ID.eq(FORM_TANKER))
            .execute()
        dsl
            .update(STUDENTS)
            .set(STUDENTS.LINKED_STUDENT_ID, FORM_TANKER)
            .where(STUDENTS.ID.eq(FORM_DEALER))
            .execute()
    }

    private fun insertExTag(
        dsl: DSLContext,
        id: Long,
        studentId: Int,
        name: String,
        mark: String,
        number: Int?,
        mode: String?,
        enabled: Boolean,
    ) {
        dsl
            .insertInto(STUDENT_EX_TAGS)
            .set(STUDENT_EX_TAGS.ID, id)
            .set(STUDENT_EX_TAGS.STUDENT_ID, studentId)
            .set(STUDENT_EX_TAGS.NAME, name)
            .set(STUDENT_EX_TAGS.MARK, mark)
            .set(STUDENT_EX_TAGS.NUMBER, number?.toShort())
            .set(STUDENT_EX_TAGS.MODE_STATE, mode)
            .set(STUDENT_EX_TAGS.DISPLAY_ORDER, id.toInt())
            .set(STUDENT_EX_TAGS.ENABLED, enabled)
            .set(STUDENT_EX_TAGS.CREATED_AT, at)
            .set(STUDENT_EX_TAGS.UPDATED_AT, at)
            .execute()
    }

    private fun insertStudent(
        dsl: DSLContext,
        student: Student,
    ) {
        dsl
            .insertInto(STUDENTS)
            .set(STUDENTS.ID, student.id)
            .set(STUDENTS.ORIGIN, "manual")
            .set(STUDENTS.NAME, student.name)
            .set(STUDENTS.ROLE, student.role)
            .set(STUDENTS.TACTIC_ROLE, student.tacticRole)
            .set(STUDENTS.ATTACK_TYPE, "explosion")
            .set(STUDENTS.DEFENSE_TYPE, "light")
            .set(STUDENTS.RELEASED_JP, true)
            .set(STUDENTS.RELEASED_GLOBAL, true)
            .set(STUDENTS.HAS_UNIQUE_ITEM, student.hasUniqueItem)
            .set(STUDENTS.CREATED_AT, at)
            .set(STUDENTS.UPDATED_AT, at)
            .execute()
    }

    private fun insertBoss(
        dsl: DSLContext,
        key: String,
        grandAssault: Boolean,
        armor: String,
        subArmor: String?,
        jp: String,
        global: String,
    ) {
        dsl
            .insertInto(BOSSES)
            .set(BOSSES.KEY, key)
            .set(BOSSES.ORIGIN, "manual")
            .set(BOSSES.NAME, "보스 $key")
            .set(BOSSES.SUPPORTS_TOTAL_ASSAULT, true)
            .set(BOSSES.SUPPORTS_GRAND_ASSAULT, grandAssault)
            .set(BOSSES.ARMOR_TYPE, armor)
            .set(BOSSES.SUB_ARMOR_TYPE, subArmor)
            .set(BOSSES.MAX_DIFFICULTY_JP, jp)
            .set(BOSSES.MAX_DIFFICULTY_GLOBAL, global)
            .set(BOSSES.CREATED_AT, at)
            .set(BOSSES.UPDATED_AT, at)
            .execute()
    }

    private fun insertTerrain(
        dsl: DSLContext,
        boss: String,
        terrain: String,
    ) {
        dsl
            .insertInto(BOSS_TERRAINS)
            .set(BOSS_TERRAINS.BOSS_KEY, boss)
            .set(BOSS_TERRAINS.TERRAIN, terrain)
            .execute()
    }

    private fun insertSeason(
        dsl: DSLContext,
        region: String,
        content: String,
        display: String,
        boss: String,
        terrain: String,
    ): Long =
        dsl
            .insertInto(SEASONS)
            .set(SEASONS.REGION, region)
            .set(SEASONS.CONTENT, content)
            .set(SEASONS.SEASON_DISPLAY, display)
            .set(SEASONS.BOSS_KEY, boss)
            .set(SEASONS.TERRAIN, terrain)
            .set(SEASONS.STARTS_AT, at)
            .set(SEASONS.ENDS_AT, at.plusDays(7))
            .set(SEASONS.ORIGIN, "manual")
            .set(SEASONS.CREATED_AT, at)
            .set(SEASONS.UPDATED_AT, at)
            .returningResult(SEASONS.ID)
            .fetchSingle()
            .value1()!!

    private fun insertSeasonArmor(
        dsl: DSLContext,
        season: Long,
        armor: String,
    ) {
        dsl
            .insertInto(SEASON_ARMOR_TYPES)
            .set(SEASON_ARMOR_TYPES.SEASON_ID, season)
            .set(SEASON_ARMOR_TYPES.ARMOR_TYPE, armor)
            .set(SEASON_ARMOR_TYPES.OPEN_DIFFICULTY, "normal")
            .execute()
    }

    private fun insertGimmick(
        dsl: DSLContext,
        id: Long,
        boss: String?,
        category: String?,
        playerAction: Boolean,
        active: Boolean,
        studentTarget: Boolean = false,
    ) {
        dsl
            .insertInto(GIMMICKS)
            .set(GIMMICKS.ID, id)
            .set(GIMMICKS.BOSS_KEY, boss)
            .set(GIMMICKS.NAME, "기믹$id")
            .set(GIMMICKS.CATEGORY, category)
            .set(GIMMICKS.PLAYER_ACTION, playerAction)
            .set(GIMMICKS.DISPLAY_ORDER, id.toInt())
            .set(GIMMICKS.ACTIVE, active)
            .set(GIMMICKS.STUDENT_TARGET, studentTarget)
            .set(GIMMICKS.CREATED_AT, at)
            .set(GIMMICKS.UPDATED_AT, at)
            .execute()
    }
}
