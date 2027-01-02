package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import java.time.LocalDate
import java.util.TreeMap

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

/**
 * One set of parties as stored. Kept in arrays, not lists of boxed numbers: the largest raids have
 * tens of thousands of sets, all on the heap until the raid is written.
 */
class CompositionTally(
    first: Clear,
    /** The clear's parties in the set's order (by [Party.key]). */
    ordered: List<Party>,
) {
    /** Students in slot order of the first (best) clear, party after party; party i ends before [ends] i. */
    private val ids = IntArray(ordered.sumOf { it.members.size })
    private val ends = IntArray(ordered.size)

    /** How often the student at each place of [ids] was the 조력자. */
    private val assisted = IntArray(ids.size)

    /**
     * Per party: its opening orders (aligned with [parties]) in the order first seen, so a full tie keeps
     * the first; made at the first one, old files have none.
     */
    private val openings = arrayOfNulls<LinkedHashMap<Opening, Opening>>(ordered.size)

    var clears = 0
        private set
    var bestRank = first.rank
        private set

    init {
        var at = 0
        ordered.forEachIndexed { index, party ->
            party.members.forEach { ids[at++] = it.studentId }
            ends[index] = at
        }
    }

    /** Students in slot order of the first (best) clear, per party. */
    val parties: List<List<Int>> get() = ends.indices.map { ids.slice(places(it)) }

    val students: List<Int> get() = ids.distinct().sorted()

    /** Per party: how often each student was the 조력자. */
    val assists: List<Map<Int, Int>>
        get() =
            ends.indices.map { index ->
                buildMap { for (at in places(index)) if (assisted[at] > 0) merge(ids[at], assisted[at], Int::plus) }
            }

    fun add(
        clear: Clear,
        ordered: List<Party>,
    ) {
        clears++
        bestRank = minOf(bestRank, clear.rank)
        ordered.forEachIndexed { index, party ->
            val places = places(index)
            // The party holds the set's students of this party, so each is found.
            for (member in party.members) {
                if (member.assist) assisted[places.first { ids[it] == member.studentId }]++
            }
            val order = IntArray(places.count())
            for ((i, at) in places.withIndex()) {
                order[i] = party.members.lastOrNull { it.studentId == ids[at] }?.opening ?: return@forEachIndexed
            }
            val map = openings[index] ?: LinkedHashMap<Opening, Opening>(2).also { openings[index] = it }
            val key = Opening(order)
            val opening = map.getOrPut(key) { key }
            opening.clears++
            opening.best = minOf(opening.best, clear.rank)
        }
    }

    /** The most common opening order of one party and its clears; a tie goes to the better rank. */
    fun opening(index: Int): Pair<List<Int>, Int>? =
        openings[index]
            ?.keys
            ?.minWithOrNull(compareByDescending<Opening> { it.clears }.thenBy { it.best })
            ?.let { it.order.toList() to it.clears }

    private fun places(index: Int) = (if (index == 0) 0 else ends[index - 1]) until ends[index]

    /** One opening order of one party, with its clears and the best rank that used it. */
    private class Opening(
        val order: IntArray,
    ) {
        var clears = 0
        var best = Int.MAX_VALUE

        override fun equals(other: Any?) = other is Opening && order.contentEquals(other.order)

        override fun hashCode() = order.contentHashCode()
    }
}

/** A set of parties as a key: each party's students sorted, led by their number, the parties in the set's order. */
class SetKey(
    ordered: List<Party>,
) {
    private val ids =
        IntArray(ordered.sumOf { it.key.size + 1 }).also { ids ->
            var at = 0
            ordered.forEach { party ->
                ids[at++] = party.key.size
                party.key.forEach { ids[at++] = it }
            }
        }
    private val hash = ids.contentHashCode()

    override fun equals(other: Any?) = other is SetKey && ids.contentEquals(other.ids)

    override fun hashCode() = hash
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
class BucketTally(
    /** False: no sets, for the usage alone (the rank group of 1,000, plan 11). */
    private val withSets: Boolean = true,
) {
    val compositions = linkedMapOf<SetKey, CompositionTally>()
    val usage = sortedMapOf<Int, UsageTally>()
    var clears = 0
        private set
    var fewest: FewestWeapons? = null
        private set

    fun add(clear: Clear) {
        clears++
        if (withSets) {
            val ordered = clear.parties.sortedWith { a, b -> compareKeys(a.key, b.key) }
            compositions.getOrPut(SetKey(ordered)) { CompositionTally(clear, ordered) }.add(clear, ordered)
        }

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

/** One page of clears as stored: its first and last rank, how many, and the clears as JSON text. */
class ClearPage(
    val firstRank: Int,
    val lastRank: Int,
    val clears: Int,
    val items: String,
)

/**
 * The rows by rank of one raid (plan 11 "By rank"), from the clears as they come, best rank first:
 * the clears per band by number of parties, the rank groups (usage to rank 1,000 and to the platinum
 * rank, sets to the platinum rank), and the clears down to the platinum rank in pages, each page
 * written as text once it is full. A band or group is counted only when every run down to it has
 * teams ([completeTo]).
 */
class RankTally(
    private val platinum: Int,
    completeTo: Int,
) {
    private val bands = BANDS.filter { it <= completeTo }
    private val groups = listOf(TOP_GROUP, platinum).filter { it <= completeTo }

    /** (armour type, band) to clears by number of parties. */
    val partyCounts = linkedMapOf<Pair<ArmorType?, Int>, TreeMap<Int, Int>>()

    /** (armour type, last rank of the group) to its tally. */
    val groupTallies = linkedMapOf<Pair<ArmorType?, Int>, BucketTally>()
    private val pages = linkedMapOf<ArmorType?, MutableList<ClearPage>>()
    private val open = linkedMapOf<ArmorType?, MutableList<Clear>>()

    /** Counts one clear of [armor]; returns how many sets it added. */
    fun add(
        armor: ArmorType?,
        clear: Clear,
    ): Int {
        for (band in bands) {
            if (clear.rank > band) continue
            partyCounts.getOrPut(armor to band) { TreeMap() }.merge(clear.parties.size, 1, Int::plus)
        }
        var added = 0
        for (group in groups) {
            if (clear.rank > group) continue
            val tally = groupTallies.getOrPut(armor to group) { BucketTally(withSets = group == platinum) }
            val before = tally.compositions.size
            tally.add(clear)
            added += tally.compositions.size - before
        }
        if (clear.rank <= platinum) {
            val page = open.getOrPut(armor) { ArrayList(PAGE_SIZE) }
            page += clear
            if (page.size == PAGE_SIZE) close(armor, page)
        }
        return added
    }

    /** The pages of each armour type, the last one closed. Call once, after the last clear. */
    fun pages(): Map<ArmorType?, List<ClearPage>> {
        open.forEach { (armor, page) -> if (page.isNotEmpty()) close(armor, page) }
        return pages
    }

    private fun close(
        armor: ArmorType?,
        page: MutableList<Clear>,
    ) {
        val items =
            page.map { clear ->
                listOf(
                    clear.rank,
                    clear.score,
                    clear.parties.map { party -> party.members.map { listOf(it.studentId, it.build.code, it.assist) } },
                )
            }
        pages.getOrPut(armor) { mutableListOf() } +=
            ClearPage(page.first().rank, page.last().rank, page.size, RankingImport.json.writeValueAsString(items))
        page.clear()
    }

    companion object {
        /** Each from rank 1 (the user, 2027-01-02); the platinum rank is always one of them. */
        val BANDS = listOf(100, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 20_000)

        /** The usage's second rank group beside the platinum rank. */
        const val TOP_GROUP = 1_000
        const val PAGE_SIZE = 50
    }
}
