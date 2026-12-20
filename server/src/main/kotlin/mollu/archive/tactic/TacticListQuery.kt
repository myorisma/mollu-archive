package mollu.archive.tactic

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.tactic.document.CodeValue
import mollu.archive.tactic.document.codeValueOf

/** How a student's grade condition compares (plan step 11, section 5, decision 6). */
enum class GradeMatch(
    override val code: String,
) : CodeValue {
    AT_MOST("atMost"),
    EXACT("exact"),
    AT_LEAST("atLeast"),
}

enum class TacticSort(
    override val code: String,
) : CodeValue {
    /** The first publish time, newest first. */
    RECENT("recent"),

    /** The like count, most first; the newer publication first when equal. */
    LIKES("likes"),
}

/** A student of a filter, with the grade asked for (1 to 9, `PartySummaries.gradeOf`) or none. */
data class StudentCondition(
    val studentId: Int,
    val grade: Int?,
)

/** The query string of `GET /tactics`, read (plan step 11, sections 4 and 5). */
data class TacticListQuery(
    val bossKey: String?,
    val content: Content?,
    val terrain: Terrain?,
    /** Any of them (spec 8, 2026-12-15); empty is every type. */
    val armorTypes: Set<ArmorType>,
    val difficulty: Difficulty?,
    /** All of them are in the tactic, each as the member's own or as the assist. */
    val include: List<StudentCondition>,
    /** None of them is in the tactic, in any slot. */
    val exclude: List<Int>,
    /** The student borrowed as the assist. */
    val assist: StudentCondition?,
    val gradeMatch: GradeMatch,
    /** Parties with a student. */
    val minParties: Int?,
    val maxParties: Int?,
    val sort: TacticSort,
    /** From 1. */
    val page: Int,
    /**
     * The liked filter (spec 8, 2026-12-05; the bookmark filter until bookmarks were merged into
     * likes): only the tactics the viewer liked and may read now, in place of the public set.
     * Members only; the service refuses a visitor.
     */
    val liked: Boolean = false,
) {
    /** Every student the filters name: each must be a student of the base data. */
    val studentIds: Set<Int>
        get() = (include.map { it.studentId } + exclude + listOfNotNull(assist?.studentId)).toSet()

    companion object {
        const val MAX_INCLUDE = 10
        const val MAX_EXCLUDE = 20

        /** Stars 1 to 5, then the unique weapon's stars. */
        const val MAX_GRADE = TacticLimits.STAR_MAX + TacticLimits.WEAPON_STAR_MAX

        /** `bosses.key` is `varchar(32)`. */
        private const val BOSS_KEY_LENGTH = 32

        /** Digits only: no sign, no space, no `1e2`. At most what a Long holds. */
        private val NUMBER = Regex("^[0-9]{1,18}$")

        /**
         * Reads the raw values, so that a comma does not make a list and a parameter sent twice is
         * seen. A parameter the list does not know is left alone (a link may carry a tracking one).
         *
         * Only the form is checked here; that the students and the boss exist is
         * [TacticListService]'s.
         *
         * @throws TacticException `invalidPage` for the page, `invalidFilter` for the rest.
         */
        fun parse(parameters: Map<String, Array<String>>): TacticListQuery {
            fun values(name: String): List<String> = parameters[name]?.toList().orEmpty()

            /** At most one value; `name=` is a value, and no valid one. */
            fun single(name: String): String? {
                val values = values(name)
                if (values.size > 1) throw invalid()
                return values.singleOrNull()
            }

            fun <T> code(
                name: String,
                fromCode: (String) -> T?,
            ): T? = single(name)?.let { fromCode(it) ?: throw invalid() }

            fun parties(name: String): Int? =
                single(name)?.let { number(it, TacticLimits.PARTIES.toLong())?.toInt() ?: throw invalid() }

            val pages = values("page")
            val page =
                if (pages.isEmpty()) {
                    1
                } else {
                    pages.singleOrNull()?.let { number(it, Int.MAX_VALUE.toLong())?.toInt() }
                        ?: throw TacticException(TacticProblemCode.INVALID_PAGE)
                }

            // Counted before anything is read, so a long query string costs nothing.
            val include = values("include")
            val exclude = values("exclude")
            if (include.size > MAX_INCLUDE || exclude.size > MAX_EXCLUDE) throw invalid()
            val included = include.map { studentCondition(it) }
            val excluded = exclude.map { studentId(it) }
            val assist = single("assist")?.let { studentCondition(it) }
            // The same student twice in one list, or excluded and asked for at once. One student
            // may be both included and the assist: the assist alone is enough for both, but with grades
            // that differ each asks for a slot of its own.
            val asked = included.map { it.studentId } + listOfNotNull(assist?.studentId)
            if (included.distinctBy { it.studentId }.size != included.size ||
                excluded.toSet().size != excluded.size ||
                excluded.any { it in asked }
            ) {
                throw invalid()
            }

            val minParties = parties("minParties")
            val maxParties = parties("maxParties")
            if (minParties != null && maxParties != null && minParties > maxParties) throw invalid()

            val boss = single("boss")
            // A NUL would fail in PostgreSQL instead of finding nothing.
            if (boss != null && (boss.length !in 1..BOSS_KEY_LENGTH || boss.any { it.isISOControl() })) {
                throw invalid()
            }

            return TacticListQuery(
                bossKey = boss,
                content = code("content") { Content.fromCode(it) },
                terrain = code("terrain") { Terrain.fromCode(it) },
                armorTypes = values("armorType").map { ArmorType.fromCode(it) ?: throw invalid() }.toSet(),
                difficulty = code("difficulty") { Difficulty.fromCode(it) },
                include = included,
                exclude = excluded,
                assist = assist,
                gradeMatch = code("gradeMatch") { codeValueOf<GradeMatch>(it) } ?: GradeMatch.AT_MOST,
                minParties = minParties,
                maxParties = maxParties,
                sort = code("sort") { codeValueOf<TacticSort>(it) } ?: TacticSort.RECENT,
                page = page,
                liked =
                    when (single("liked")) {
                        null, "false" -> false
                        "true" -> true
                        else -> throw invalid()
                    },
            )
        }

        /** A whole number from 1 to [max], or null. */
        private fun number(
            value: String,
            max: Long,
        ): Long? = value.takeIf { NUMBER.matches(it) }?.toLong()?.takeIf { it in 1..max }

        private fun studentId(value: String): Int = number(value, Int.MAX_VALUE.toLong())?.toInt() ?: throw invalid()

        /** `studentId` or `studentId:grade`. */
        private fun studentCondition(value: String): StudentCondition {
            val parts = value.split(':')
            if (parts.size > 2) throw invalid()
            val grade = parts.getOrNull(1)?.let { number(it, MAX_GRADE.toLong())?.toInt() ?: throw invalid() }
            return StudentCondition(studentId(parts[0]), grade)
        }

        private fun invalid() = TacticException(TacticProblemCode.INVALID_FILTER)
    }
}
