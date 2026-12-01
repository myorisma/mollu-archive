package mollu.archive.basedata

import mollu.archive.basedata.schaledb.SeasonKey
import java.time.Instant
import kotlin.math.abs
import kotlin.math.sign

/**
 * The merged seasons (spec v1.25 and v1.32; 5 "시즌", 6.2 `seasons`, 14 items 56 and 63). The Japanese schedule
 * opens a season first and the global one follows with the same content, so a global season and
 * its Japanese partner are one season. The rows stay per region; `seasons.jp_season_id` of the
 * global row points at its partner. The Japanese row represents the merged season, and a global
 * row without a partner represents itself.
 *
 * A global row and a Japanese row pair when they have the same content, boss and terrain (a grand
 * assault also the same list of armor types), the Japanese one started first, and the Japanese
 * display number is the global one plus [numberGap] (stage 1, [automatic]). The early global
 * seasons opened in another order than the Japanese ones, so stage 2 ([widened]) pairs the rows
 * that nothing else paired when the Japanese number minus the global one is in [WINDOW]: the gap
 * closest to [numberGap] first, and never across a pair of stage 1 or one it made before. A display number that is not
 * a whole number (`BETA`) never pairs. The correction field [FIELD] of a global row overrides the rule: its value
 * is the Japanese season's key, or JSON null to leave the row without a partner. A corrected pair
 * must still keep the same boss, terrain and armor types; when it does not, the import stops
 * ([SeasonPairingException]), as it does for a boss gimmick file that names another boss.
 */
internal object SeasonPairing {
    /** The correction field of a season that sets its partner. Not a [SeasonField]: no row column holds it. */
    const val FIELD = "pairedJpSeason"

    /** The Japanese display number minus the global one that stage 2 ([widened]) allows, both ends included. */
    val WINDOW = 0..5

    /** Japanese display number minus global display number. */
    fun numberGap(content: Content): Int =
        when (content) {
            Content.TOTAL_ASSAULT -> 3
            Content.GRAND_ASSAULT -> 0
        }

    fun isPairingCorrection(correction: Correction): Boolean =
        correction.entity == BaseDataEntity.SEASON && correction.field == FIELD

    /**
     * Stage 1 for a [FIELD] correction ([BaseDataValidator.checkCorrection]): the row is a global
     * season and the value is JSON null or the key of a Japanese season of the same content. Null
     * when it passes. Whether that season exists and fits is checked in [pairs].
     */
    fun checkCorrection(correction: Correction): String? {
        val row = parseSeasonKey(correction.entityKey) ?: return "the key is not a season key"
        if (row.region != Region.GLOBAL) return "$FIELD is set on the global season, not on a Japanese one"
        val value = correction.value
        if (value.isNull) return null
        val target = if (value.isString) parseSeasonKey(value.stringValue()) else null
        return when {
            target == null || target.region != Region.JP -> {
                "$FIELD is not null or a Japanese season key, as jp/total_assault/98"
            }

            target.content != row.content -> {
                "$FIELD names a season of the other content"
            }

            else -> {
                null
            }
        }
    }

    /** The Japanese key a checked [FIELD] correction names; null for JSON null. */
    fun target(correction: Correction): SeasonKey? =
        if (correction.value.isNull) null else requireNotNull(parseSeasonKey(correction.value.stringValue()))

    /** Why [global] and [jp] cannot be one season (same boss, terrain and armor types), or null. */
    fun mismatch(
        global: PairingRow,
        jp: PairingRow,
    ): String? =
        when {
            global.key.content != jp.key.content -> "the content differs"
            global.bossKey != jp.bossKey -> "the boss differs (${global.bossKey}, ${jp.bossKey})"
            global.terrain != jp.terrain -> "the terrain differs (${global.terrain.code}, ${jp.terrain.code})"
            global.armorTypes != jp.armorTypes -> "the armor types differ"
            else -> null
        }

    /**
     * Stage 1, the pairs by the number gap [numberGap] alone: global key to Japanese key. A Japanese
     * row that two global rows would take, or a global row with two candidates, pairs with neither.
     */
    fun automatic(rows: Collection<PairingRow>): Map<SeasonKey, SeasonKey> {
        val jpByNumber =
            rows
                .filter { it.key.region == Region.JP && it.number != null }
                .groupBy { it.key.content to it.number!! }
        val found =
            rows
                .filter { it.key.region == Region.GLOBAL && it.number != null }
                .mapNotNull { global ->
                    val candidates =
                        jpByNumber[global.key.content to global.number!! + numberGap(global.key.content)]
                            .orEmpty()
                            .filter { mismatch(global, it) == null && it.startsAt.isBefore(global.startsAt) }
                    candidates.singleOrNull()?.let { global.key to it.key }
                }
        val taken = found.groupingBy { it.second }.eachCount()
        return found.filter { taken.getValue(it.second) == 1 }.toMap()
    }

    /**
     * The pairs with the corrections laid over the rule. [corrections] are checked [FIELD]
     * corrections of global rows that exist and are not manual: global key to Japanese key, or to
     * null to leave the row alone. A corrected pair takes its Japanese row from a pair of the rule.
     * Stage 2 ([widened]) then pairs what is still free.
     *
     * @throws SeasonPairingException a corrected Japanese season that does not exist or does not fit,
     *   or one that two corrections name.
     */
    fun pairs(
        rows: Collection<PairingRow>,
        corrections: Map<SeasonKey, SeasonKey?>,
    ): Map<SeasonKey, SeasonKey> {
        val byKey = rows.associateBy { it.key }
        val corrected = corrections.filterValues { it != null }.mapValues { it.value!! }
        corrected.values
            .groupingBy { it }
            .eachCount()
            .filterValues { it > 1 }
            .keys
            .firstOrNull()
            ?.let { throw SeasonPairingException("two $FIELD corrections name $it; it pairs with one global season") }
        for ((globalKey, jpKey) in corrected) {
            val global = byKey.getValue(globalKey)
            val jp =
                byKey[jpKey]
                    ?: throw SeasonPairingException("season $globalKey: $FIELD names $jpKey, which is no season")
            mismatch(global, jp)?.let {
                throw SeasonPairingException("season $globalKey: $FIELD names $jpKey, but $it")
            }
        }
        val claimed = corrected.values.toSet()
        val stage1 = automatic(rows)
        val kept = stage1.filter { (global, jp) -> global !in corrections && jp !in claimed }
        val fixed = kept + corrected
        return fixed + widened(rows, fixed, corrections.keys + stage1.keys + stage1.values, ordered = kept)
    }

    /**
     * Stage 2: new pairs among the numbered rows that neither [fixed] (the pairs of stage 1 and of
     * the corrections) nor [leftAlone] holds. [leftAlone] has every row stage 1 paired, also one a
     * correction took the partner from, and every global row a correction sets, also to null.
     *
     * A candidate fits as in stage 1 ([mismatch], the Japanese row started first), and its gap, the
     * Japanese number minus the global one, is in [WINDOW]. The candidates are tried by how far the
     * gap is from [numberGap], then by global number, then by Japanese number, then by external ID.
     * One is taken when both rows are still free and it does not cross a pair of the same content in
     * [ordered] (the kept pairs of stage 1) or taken before it: a global row with a smaller number
     * than another needs a Japanese partner with a smaller number too. A corrected pair does not
     * count: a correction often records two seasons that opened in the other order, and the season
     * swapped with it must still be able to pair (spec 14 item 63).
     */
    fun widened(
        rows: Collection<PairingRow>,
        fixed: Map<SeasonKey, SeasonKey>,
        leftAlone: Set<SeasonKey>,
        ordered: Map<SeasonKey, SeasonKey>,
    ): Map<SeasonKey, SeasonKey> {
        val byKey = rows.associateBy { it.key }
        val free =
            rows.filter {
                it.number != null && it.key !in leftAlone && it.key !in fixed &&
                    it.key !in fixed.values
            }
        val globals = free.filter { it.key.region == Region.GLOBAL }
        val jps = free.filter { it.key.region == Region.JP }
        val candidates =
            globals
                .flatMap { global ->
                    jps
                        .filter { jp ->
                            jp.key.content == global.key.content &&
                                jp.number!! - global.number!! in WINDOW &&
                                mismatch(global, jp) == null &&
                                jp.startsAt.isBefore(global.startsAt)
                        }.map { global to it }
                }.sortedWith(
                    compareBy<Pair<PairingRow, PairingRow>>(
                        { (global, jp) -> abs(jp.number!! - global.number!! - numberGap(global.key.content)) },
                        { it.first.number },
                        { it.second.number },
                        { it.first.key.externalId },
                        { it.second.key.externalId },
                    ),
                )
        val made =
            ordered.mapNotNull { (global, jp) -> numbered(byKey[global], byKey[jp]) }.toMutableList()
        val found = linkedMapOf<SeasonKey, SeasonKey>()
        val taken = mutableSetOf<SeasonKey>()
        for ((global, jp) in candidates) {
            if (global.key in found || jp.key in taken) continue
            val pair = NumberedPair(global.key.content, global.number!!, jp.number!!)
            if (made.any { it.crosses(pair) }) continue
            found[global.key] = jp.key
            taken += jp.key
            made += pair
        }
        return found
    }

    private fun numbered(
        global: PairingRow?,
        jp: PairingRow?,
    ): NumberedPair? {
        val globalNumber = global?.number ?: return null
        val jpNumber = jp?.number ?: return null
        return NumberedPair(global.key.content, globalNumber, jpNumber)
    }

    /** A pair by its display numbers, for the crossing check of [widened]. */
    private data class NumberedPair(
        val content: Content,
        val global: Int,
        val jp: Int,
    ) {
        /** Same content, and the two orders disagree. Equal numbers on one side count as crossing. */
        fun crosses(other: NumberedPair): Boolean =
            content == other.content && global.compareTo(other.global).sign * jp.compareTo(other.jp).sign <= 0
    }
}

/** What pairing needs to know about one `seasons` row with a key: its effective values. */
internal data class PairingRow(
    val id: Long,
    val key: SeasonKey,
    val display: String,
    val bossKey: String,
    val terrain: Terrain,
    val startsAt: Instant,
    /** Grand assault only; the open difficulties do not matter. */
    val armorTypes: Set<ArmorType>,
    val manual: Boolean,
    /** `seasons.jp_season_id` as it is now. */
    val jpSeasonId: Long?,
) {
    /** The display number as a whole number; null for `BETA` and anything else that is not one. */
    val number: Int? get() = display.takeIf { DIGITS.matches(it) }?.toIntOrNull()

    private companion object {
        val DIGITS = Regex("^[0-9]{1,9}$")
    }
}

/** How the run paired the seasons ([SeasonPairing]), apart from the five counts of `import_runs`. */
data class SeasonPairCounts(
    /** Global rows with a partner after the run. */
    val paired: Int = 0,
    /** Global rows whose partner was set, changed or taken off by the run. */
    val changed: Int = 0,
    /** Tactics moved to the season that now represents theirs. */
    val tacticsMoved: Int = 0,
)

/** A corrected pair that breaks the rule. The run stops and T2 rolls back; the data is as it was. */
class SeasonPairingException(
    message: String,
) : RuntimeException(message)
