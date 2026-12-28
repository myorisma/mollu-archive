package mollu.archive.tactic

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_TERRAINS
import mollu.archive.jooq.tables.references.GIMMICKS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.SEASON_ARMOR_TYPES
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.STUDENT_EX_TAGS
import org.jooq.DSLContext
import org.springframework.stereotype.Component

/** What the validator needs to know about a boss (spec 6.5-4, 6.5-5). */
data class BossReference(
    val key: String,
    val supportsTotalAssault: Boolean,
    val supportsGrandAssault: Boolean,
    /** The main armor type; a total assault tactic must have it. */
    val armorType: ArmorType,
    /** Null: not released in that region. */
    val maxDifficultyJp: Difficulty?,
    val maxDifficultyGlobal: Difficulty?,
    val terrains: Set<Terrain>,
) {
    fun supports(content: Content): Boolean =
        when (content) {
            Content.TOTAL_ASSAULT -> supportsTotalAssault
            Content.GRAND_ASSAULT -> supportsGrandAssault
        }
}

/** What the validator needs to know about a season (spec 6.5-6). */
data class SeasonReference(
    val id: Long,
    /** False for a global row with a Japanese partner: the Japanese row represents the merged season. */
    val representative: Boolean,
    val content: Content,
    val bossKey: String,
    val terrain: Terrain,
    /** A grand assault season's armor types; empty for total assault. */
    val armorTypes: Set<ArmorType>,
)

/** A gimmick's owner. Null [bossKey]: a common block, good for any boss (spec 6.5-2). */
data class GimmickReference(
    val id: Long,
    val bossKey: String?,
    /** Its block may name one student of the party (spec 6.5-2). */
    val studentTarget: Boolean,
)

/**
 * What the validator needs to know about a student (spec 6.5): whether it has a unique item, and
 * the other form of a student with two forms, which counts as the same student.
 */
data class StudentReference(
    val id: Int,
    val hasUniqueItem: Boolean,
    val linkedStudentId: Int?,
)

/**
 * An EX step tag's owner (spec 6.5-2): an `ex` block may name only its own student's tags. Only a
 * tag with [targetCount] 2 allows a `secondTarget` (spec 6.3).
 */
data class ExTagReference(
    val id: Long,
    val studentId: Int,
    val targetCount: Int,
)

/**
 * The base data and gimmicks the validator checks a tactic against (plan step 6, section 6). A
 * few queries per request: one `in` for the students (with their unique item and other form), one
 * for the gimmicks, one for the EX step tags, the boss with its terrains, the season with its armor
 * types. Switched-off gimmicks and
 * tags are found too: a tactic that already uses one must save again (spec 6.5-2).
 */
interface TacticReferences {
    /** The students among [ids], by ID. */
    fun students(ids: Set<Int>): Map<Int, StudentReference>

    /** The gimmicks among [ids], by ID. */
    fun gimmicks(ids: Set<Long>): Map<Long, GimmickReference>

    /** The EX step tags among [ids], by ID, switched-off ones included. */
    fun exTags(ids: Set<Long>): Map<Long, ExTagReference>

    fun boss(key: String): BossReference?

    fun season(id: Long): SeasonReference?
}

@Component
class JooqTacticReferences(
    private val dsl: DSLContext,
) : TacticReferences {
    override fun students(ids: Set<Int>): Map<Int, StudentReference> {
        if (ids.isEmpty()) return emptyMap()
        return dsl
            .select(STUDENTS.ID, STUDENTS.HAS_UNIQUE_ITEM, STUDENTS.LINKED_STUDENT_ID)
            .from(STUDENTS)
            .where(STUDENTS.ID.`in`(ids))
            .fetch { StudentReference(it.value1()!!, it.value2()!!, it.value3()) }
            .associateBy { it.id }
    }

    override fun gimmicks(ids: Set<Long>): Map<Long, GimmickReference> {
        if (ids.isEmpty()) return emptyMap()
        return dsl
            .select(GIMMICKS.ID, GIMMICKS.BOSS_KEY, GIMMICKS.STUDENT_TARGET)
            .from(GIMMICKS)
            .where(GIMMICKS.ID.`in`(ids))
            .fetch { GimmickReference(it.value1()!!, it.value2(), it.value3()!!) }
            .associateBy { it.id }
    }

    override fun exTags(ids: Set<Long>): Map<Long, ExTagReference> {
        if (ids.isEmpty()) return emptyMap()
        return dsl
            .select(STUDENT_EX_TAGS.ID, STUDENT_EX_TAGS.STUDENT_ID, STUDENT_EX_TAGS.TARGET_COUNT)
            .from(STUDENT_EX_TAGS)
            .where(STUDENT_EX_TAGS.ID.`in`(ids))
            .fetch { ExTagReference(it.value1()!!, it.value2()!!, it.value3()!!.toInt()) }
            .associateBy { it.id }
    }

    override fun boss(key: String): BossReference? {
        val row = dsl.selectFrom(BOSSES).where(BOSSES.KEY.eq(key)).fetchOne() ?: return null
        val terrains =
            dsl
                .select(BOSS_TERRAINS.TERRAIN)
                .from(BOSS_TERRAINS)
                .where(BOSS_TERRAINS.BOSS_KEY.eq(key))
                .fetch { code(it.value1()) { c -> Terrain.fromCode(c) } }
                .toSet()
        return BossReference(
            key = row.key!!,
            supportsTotalAssault = row.supportsTotalAssault!!,
            supportsGrandAssault = row.supportsGrandAssault!!,
            armorType = code(row.armorType) { c -> ArmorType.fromCode(c) },
            maxDifficultyJp = row.maxDifficultyJp?.let { code(it) { c -> Difficulty.fromCode(c) } },
            maxDifficultyGlobal = row.maxDifficultyGlobal?.let { code(it) { c -> Difficulty.fromCode(c) } },
            terrains = terrains,
        )
    }

    override fun season(id: Long): SeasonReference? {
        val row = dsl.selectFrom(SEASONS).where(SEASONS.ID.eq(id)).fetchOne() ?: return null
        val armorTypes =
            dsl
                .select(SEASON_ARMOR_TYPES.ARMOR_TYPE)
                .from(SEASON_ARMOR_TYPES)
                .where(SEASON_ARMOR_TYPES.SEASON_ID.eq(id))
                .fetch { code(it.value1()) { c -> ArmorType.fromCode(c) } }
                .toSet()
        return SeasonReference(
            id = row.id!!,
            representative = row.jpSeasonId == null,
            content = code(row.content) { c -> Content.fromCode(c) },
            bossKey = row.bossKey!!,
            terrain = code(row.terrain) { c -> Terrain.fromCode(c) },
            armorTypes = armorTypes,
        )
    }

    /** The column checks allow only known codes, so an unknown one is a broken database. */
    private fun <T> code(
        value: String?,
        fromCode: (String) -> T?,
    ): T = checkNotNull(value?.let(fromCode)) { "Unknown code in the base data: $value" }
}
