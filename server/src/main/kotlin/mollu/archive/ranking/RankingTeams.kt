package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import java.time.LocalDate

/**
 * A student's build in the files (`build`), mapped to an order of our own (research 6): as text
 * `four` sorts after `UE30`. UE30 to UE60 are 전용무기 1 to 4.
 */
enum class Build(
    val code: String,
    val file: String,
) {
    STAR1("star1", "one"),
    STAR2("star2", "two"),
    STAR3("star3", "three"),
    STAR4("star4", "four"),
    STAR5("star5", "five"),
    WEAPON1("weapon1", "UE30"),
    WEAPON2("weapon2", "UE40"),
    WEAPON3("weapon3", "UE50"),
    WEAPON4("weapon4", "UE60"),
    ;

    val hasWeapon: Boolean get() = this >= WEAPON1

    companion object {
        fun fromFile(value: String): Build =
            entries.firstOrNull { it.file == value }
                ?: throw RaidRefusedException("unknown build '${RankingManifest.outside(value)}'")
    }
}

/** One student of one party. [opening] is `mulligan`, the opening skill order; null where the file has none. */
data class Member(
    val studentId: Int,
    val build: Build,
    val slot: Int,
    val assist: Boolean,
    val opening: Int?,
)

/** One party, students in slot order. */
data class Party(
    val members: List<Member>,
) {
    /** The students, sorted: the party's part of a set's key. */
    val key: List<Int> = members.map { it.studentId }.sorted()
}

/** One clear of one armour type (총력전: of the raid). [score] is that armour type's own for 대결전, [rank] the season's. */
data class Clear(
    val rank: Int,
    val score: Int,
    val parties: List<Party>,
)

/**
 * A run left out of the team tables only (plan 6, S80): season, rank, student and build together.
 * The ranks, the cut and the curve keep it.
 */
data class LeftOutRun(
    val content: Content,
    val startDay: LocalDate,
    val rank: Int,
    val studentId: Int,
    /** Null: the file's build for it is not known, so the rule matches nothing (and says so). */
    val build: Build?,
)

object RankingTeams {
    /**
     * S80 (2025-07-30): the other project's code removes one run as fraud, rank 13,622 with student
     * 10059 and its code 10059510. Two readings of that code, neither checked in a file: student
     * 10059 + 5 stars + 전용무기 1 + not borrowed (UE30 in our column), or "star1 UE3" as its own
     * log writes it. Until a file shows which build our column holds, the build stays null and the
     * rule matches nothing.
     */
    val LEFT_OUT: List<LeftOutRun> =
        listOf(LeftOutRun(Content.TOTAL_ASSAULT, LocalDate.of(2025, 7, 30), 13_622, 10059, build = null))

    /** The same party recorded twice in one clear counts once (S43): exact copies only. */
    fun fold(clear: Clear): Clear {
        val distinct = clear.parties.distinctBy { party -> party.members.sortedBy { it.slot } }
        return if (distinct.size == clear.parties.size) clear else clear.copy(parties = distinct)
    }

    /**
     * A student the player's own twice, or borrowed twice, in one clear (after [fold]), or own and
     * borrowed in the same party: null when none. Own in one party and borrowed in another is allowed.
     */
    fun twice(clear: Clear): String? =
        clear.parties
            .flatMap { it.members }
            .groupingBy { it.studentId to it.assist }
            .eachCount()
            .entries
            .firstOrNull { it.value > 1 }
            ?.let { (key, _) ->
                "student ${key.first} ${if (key.second) "borrowed" else "own"} twice at rank ${clear.rank}"
            }
            ?: clear.parties.firstNotNullOfOrNull { p ->
                p.members.groupingBy { it.studentId }.eachCount().entries.firstOrNull { it.value > 1 }?.let {
                    "student ${it.key} own and borrowed in one party at rank ${clear.rank}"
                }
            }

    fun assists(clear: Clear): Int = clear.parties.sumOf { party -> party.members.count { it.assist } }
}

/** Where a clear is counted: armour type (null for 총력전) and difficulty (null when not known). */
data class Bucket(
    val armor: ArmorType?,
    val difficulty: Difficulty?,
)

/** One set of parties as stored. */
class CompositionTally(
    first: Clear,
    /** The clear's parties in the set's order (by [Party.key]). */
    ordered: List<Party>,
) {
    /** Students in slot order of the first (best) clear, per party. */
    val parties: List<List<Int>> = ordered.map { party -> party.members.map { it.studentId } }
    val students: List<Int> = parties.flatten().distinct().sorted()
    var clears = 0
        private set
    var bestRank = first.rank
        private set

    /** Per party: how often each student was the 조력자. */
    val assists: List<MutableMap<Int, Int>> = parties.map { mutableMapOf() }

    /** Per party: clears per opening order (aligned with [parties]), and the best rank that used it. */
    val openings: List<MutableMap<List<Int>, IntArray>> = parties.map { mutableMapOf() }

    fun add(
        clear: Clear,
        ordered: List<Party>,
    ) {
        clears++
        bestRank = minOf(bestRank, clear.rank)
        ordered.forEachIndexed { index, party ->
            party.members.filter { it.assist }.forEach { assists[index].merge(it.studentId, 1, Int::plus) }
            val byStudent = party.members.associateBy { it.studentId }
            val opening = parties[index].map { byStudent[it]?.opening }
            if (opening.all { it != null }) {
                val count = openings[index].getOrPut(opening.map { it!! }) { intArrayOf(0, clear.rank) }
                count[0]++
                count[1] = minOf(count[1], clear.rank)
            }
        }
    }

    /** The most common opening order of one party and its clears; a tie goes to the better rank. */
    fun opening(index: Int): Pair<List<Int>, Int>? =
        openings[index]
            .entries
            .minWithOrNull(compareByDescending<Map.Entry<List<Int>, IntArray>> { it.value[0] }.thenBy { it.value[1] })
            ?.let { it.key to it.value[0] }
}

/** One student in one bucket. */
class UsageTally {
    var clears = 0
    var ownClears = 0
    var assistClears = 0
    val ownBuilds = sortedMapOf<Build, Int>()
    val assistBuilds = sortedMapOf<Build, Int>()
}

/** The clear with the fewest 전용무기 among the player's own students. */
data class FewestWeapons(
    val weapons: Int,
    val clear: Clear,
)

/** Everything the team tables get from one bucket. */
class BucketTally {
    val compositions = linkedMapOf<List<List<Int>>, CompositionTally>()
    val usage = sortedMapOf<Int, UsageTally>()
    var clears = 0
        private set
    var fewest: FewestWeapons? = null
        private set

    fun add(clear: Clear) {
        clears++
        val ordered = clear.parties.sortedWith { a, b -> compareKeys(a.key, b.key) }
        val key = ordered.map { it.key }
        compositions.getOrPut(key) { CompositionTally(clear, ordered) }.add(clear, ordered)

        val members = clear.parties.flatMap { it.members }
        for (studentId in members.map { it.studentId }.distinct()) {
            val tally = usage.getOrPut(studentId) { UsageTally() }
            val mine = members.filter { it.studentId == studentId }
            tally.clears++
            if (mine.any { !it.assist }) tally.ownClears++
            if (mine.any { it.assist }) tally.assistClears++
            mine.forEach { (if (it.assist) tally.assistBuilds else tally.ownBuilds).merge(it.build, 1, Int::plus) }
        }

        val weapons = members.count { !it.assist && it.build.hasWeapon }
        val best = fewest
        if (best == null || weapons < best.weapons || (weapons == best.weapons && clear.rank < best.clear.rank)) {
            fewest = FewestWeapons(weapons, clear)
        }
    }

    private fun compareKeys(
        a: List<Int>,
        b: List<Int>,
    ): Int {
        for (i in 0 until minOf(a.size, b.size)) {
            if (a[i] != b[i]) return a[i].compareTo(b[i])
        }
        return a.size.compareTo(b.size)
    }
}
