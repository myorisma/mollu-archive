package mollu.archive.recruitment

import mollu.archive.tactic.document.CodeValue
import java.time.Instant

/** `recruitment_banners.type` (plan 3.1). */
enum class BannerType(
    override val code: String,
) : CodeValue {
    PICKUP("pickup"),
    SPECIAL_PICKUP("special_pickup"),
    FES("fes"),
    RECOLLECT("recollect"),
    ENCORE("encore"),
}

/** `recruitment_periods.pool` (plan 3.1): a 리콜렉트 or 앙코르 run is its own period, apart from the usual one. */
enum class RecruitmentPool(
    override val code: String,
) : CodeValue {
    MAIN("main"),
    RECOLLECT("recollect"),
    ENCORE("encore"),
    ;

    companion object {
        /** A 리콜렉트 or 앙코르 banner's own pool; every other type the usual one. */
        fun of(type: BannerType): RecruitmentPool =
            when (type) {
                BannerType.RECOLLECT -> RECOLLECT
                BannerType.ENCORE -> ENCORE
                else -> MAIN
            }
    }
}

/** `recruitment_banners.stack_scope`: 통상 스택, 한정 스택 or none (glossary). */
enum class StackScope(
    override val code: String,
) : CodeValue {
    REGULAR("regular"),
    SPECIAL("special"),
    NONE("none"),
}

/** How a pickup copy came (plan 5): 그냥 나옴, 반천장, 천장. */
enum class PityTag(
    override val code: String,
) : CodeValue {
    NATURAL("natural"),
    HALF("half"),
    CEILING("ceiling"),
}

/** Whose a tag or a mode is: the rule's or the member's (plan 4.2). */
enum class PitySource(
    override val code: String,
) : CodeValue {
    AUTO("auto"),
    MANUAL("manual"),
}

/** What a ★3 entry is to its banner (plan 4.1): its pickup (픽업), another same-period banner's pickup (픽업 외), or any other. */
enum class StudentKind(
    override val code: String,
) : CodeValue {
    PICKUP("pickup"),
    OTHER_PICKUP("otherPickup"),
    OTHER("other"),
}

/**
 * Why a record's tags are manual (plan 5.4; design standard 63.6), the first that applies. A banner
 * before the rule change is never manual: the old rule has no tags to choose (old-rule plan 3.2).
 */
enum class ManualReason(
    override val code: String,
) : CodeValue {
    STRADDLES_RULE("straddlesRule"),
    NO_SCOPE("noScope"),
    TWO_PICKUPS("twoPickups"),
    STUDENTS_UNNAMED("studentsUnnamed"),
    NO_START_STACK("noStartStack"),
    NO_END_STACK("noEndStack"),
    PICKUPS_BEYOND_BOUND("pickupsBeyondBound"),
    SETTING_OFF("settingOff"),

    /** The member gave a tag or a 반천장 실패 count of their own (for one, 직접 고르기). */
    OWN_CHOICE("ownChoice"),
}

/** Plan 5.3 and design standard 63.6, in the design's order. None blocks saving. */
enum class WarningCode(
    override val code: String,
) : CodeValue {
    /** `value`: N − k, the largest end stack. */
    END_STACK_RANGE("endStackRange"),

    /** `value`: c, the counter at the pickup. */
    PAST_CEILING("pastCeiling"),

    /** `value`: S + N, the end stack with no pickup. */
    END_STACK_NO_PICKUP("endStackNoPickup"),
    CEILING_MISSED("ceilingMissed"),

    /** `value`: the derived 반천장 실패 count. */
    HALF_FAILURE_WITHOUT_OTHER("halfFailureWithoutOther"),

    /** `bannerId` and `value`: the previous record's banner and end stack. */
    START_STACK_DIFFERS("startStackDiffers"),

    /** `bannerId`: a same-scope banner between two records with no record. */
    MISSING_RECORD("missingRecord"),

    /** `bannerId`: another recorded banner of the same period and scope. */
    SAME_SCOPE_IN_PERIOD("sameScopeInPeriod"),

    /** `bannerId` and `value`: the other scope's latest record and its end stack. */
    OTHER_SCOPE_END("otherScopeEnd"),

    /** On a period block (old-rule plan 3.2), `value`: floor(points / 200), fewer than the exchanges made. */
    EXCHANGES_BEYOND_POINTS("exchangesBeyondPoints"),
}

data class RecruitmentWarning(
    val code: WarningCode,
    val bannerId: Long? = null,
    val value: Int? = null,
)

/** A start stack prefill (plan 4.1): the previous same-scope record's end, 0 for the scope's first banner, or none. */
data class StackPrefill(
    val value: Int?,
    /** The record it came from; null for 0 (the scope's first banner) and for none. */
    val fromBannerId: Long?,
)

/** The facts of one banner the calculation needs. */
data class BannerFacts(
    val id: Long,
    val periodId: Long,
    val type: BannerType,
    val scope: StackScope,
    val startsAt: Instant,
    val endsAt: Instant,
    val pickupIds: List<Int>,
    /** How many of [pickupIds] are ★3: a launch-era tab's ★2 second pickup does not stop the rule. */
    val star3Pickups: Int = pickupIds.size,
)

/** One ★3 entry as stored: the member's own tag, if any, and on a pinned record the rule's tag at pin time. */
data class EntryFacts(
    val studentId: Int,
    val ownTag: PityTag? = null,
    val frozenTag: PityTag? = null,
)

/** One record as the member gave it. [startStack] is the typed one when [startTyped]. */
data class RecordFacts(
    val bannerId: Long,
    val createdAt: Instant,
    val gemPulls: Int,
    val ticketPulls: Int,
    val freePulls: Int,
    val star3Count: Int,
    val unnamed: Boolean,
    val startStack: Int?,
    val startTyped: Boolean,
    val endStack: Int?,
    val entries: List<EntryFacts>,
    val ownHalfFailures: Int?,
    /** Saved after 직접 고르기 (plan 4.2): manual even with every value equal to the rule's. */
    val ownChoice: Boolean = false,
    /** With [ownChoice]: the rule's 반천장 실패 count at pin time. */
    val frozenHalfFailures: Int? = null,
) {
    val pulls: Int get() = gemPulls + ticketPulls + freePulls
}

data class EvaluatedEntry(
    val studentId: Int,
    val kind: StudentKind,
    val tag: PityTag?,
    val source: PitySource,
)

/** One record after the calculation. */
data class Evaluation(
    val facts: RecordFacts,
    /** The start stack used: typed, or the prefill; null where the banner has none. */
    val startStack: Int?,
    val endStack: Int?,
    val prefill: StackPrefill,
    val mode: PitySource,
    val manualReason: ManualReason?,
    val entries: List<EvaluatedEntry>,
    val derivedHalfFailures: Int?,
    val halfFailures: Int,
    val warnings: List<RecruitmentWarning>,
)

/**
 * A member's records over the banner list (plan 4, 5): the prefills, the derived tags and the
 * warnings that look across records. Pure: the service loads and stores.
 *
 * Pull order is the banner's start time, then the record's creation time (plan 4.1). An end
 * stack is always the member's, so a prefill depends only on the previous record's end, and a
 * typed start stack is never overwritten.
 */
class RecruitmentBook(
    banners: Collection<BannerFacts>,
    records: Collection<RecordFacts>,
    private val pityAuto: Boolean,
) {
    private val banners = banners.associateBy { it.id }

    /** Pull order (plan 4.1): banner start, then creation time; the banner ID settles a tie. */
    private val pullOrder = compareBy<Triple<Instant, Instant, Long>>({ it.first }, { it.second }, { it.third })
    private val ordered = records.sortedWith(compareBy(pullOrder) { key(it.bannerId, it.createdAt) })
    private val recordedIds = records.map { it.bannerId }.toSet()

    private fun banner(record: RecordFacts): BannerFacts = banners.getValue(record.bannerId)

    private fun key(
        bannerId: Long,
        createdAt: Instant,
    ) = Triple(banners.getValue(bannerId).startsAt, createdAt, bannerId)

    /** Whether the banner ran under the stack rule: before it, straddling its start, or after. */
    private enum class Era { BEFORE, STRADDLING, STACKED }

    private fun era(banner: BannerFacts): Era =
        when {
            RecruitmentPity.oldRule(banner.endsAt) -> Era.BEFORE
            banner.startsAt.isBefore(RecruitmentPity.STACK_START) -> Era.STRADDLING
            else -> Era.STACKED
        }

    private fun hasStack(banner: BannerFacts): Boolean = era(banner) != Era.BEFORE && banner.scope != StackScope.NONE

    /** The member's latest record of [scope] before [bannerId] at [createdAt], in pull order. */
    private fun previous(
        scope: StackScope,
        bannerId: Long,
        createdAt: Instant,
    ): RecordFacts? {
        val at = key(bannerId, createdAt)
        return ordered.lastOrNull {
            val b = banner(it)
            b.scope == scope && hasStack(b) && pullOrder.compare(key(it.bannerId, it.createdAt), at) < 0
        }
    }

    /** Plan 4.1: the start stack a record of [bannerId] made at [createdAt] starts from. */
    fun prefill(
        bannerId: Long,
        createdAt: Instant,
    ): StackPrefill {
        val banner = banners.getValue(bannerId)
        if (era(banner) != Era.STACKED || banner.scope == StackScope.NONE) return StackPrefill(null, null)
        previous(banner.scope, bannerId, createdAt)?.let { return StackPrefill(it.endStack, it.bannerId) }
        val first =
            banners.values.none {
                it.scope == banner.scope && hasStack(it) && it.startsAt.isBefore(banner.startsAt)
            }
        return if (first) StackPrefill(0, null) else StackPrefill(null, null)
    }

    /**
     * The start stack to store for [startStack] sent by the member, and whether it counts as typed:
     * only when it differs from the prefill. Null on a banner with no start stack (design standard
     * 63.6: before the rule, straddling it, or no scope).
     */
    fun startStackOf(
        bannerId: Long,
        createdAt: Instant,
        startStack: Int?,
    ): Pair<Int?, Boolean> {
        val banner = banners.getValue(bannerId)
        if (era(banner) != Era.STACKED || banner.scope == StackScope.NONE) return null to false
        val prefill = prefill(bannerId, createdAt).value
        return if (startStack == null || startStack == prefill) prefill to false else startStack to true
    }

    /** The end stack to store: null on a banner with no stack (straddling banners keep theirs). */
    fun endStackOf(
        bannerId: Long,
        endStack: Int?,
    ): Int? = endStack.takeIf { hasStack(banners.getValue(bannerId)) }

    /**
     * [record] with the own values that only repeat the rule's dropped (plan 4.2): a form that sends
     * back what `GET` gave does not make the record manual. A 반천장 실패 count of 0 where the rule
     * cannot tell is the default, so it goes too. A pinned record ([RecordFacts.ownChoice]) keeps the
     * rule's values of this moment as frozen ones, so a later recompute does not move them. [stored] is the
     * record as saved before: an echo of its own tag stays the member's. With [keepPin] (the save keeps the
     * pin and the rule inputs) its frozen values stand for the rule's, so an echo of them stays the rule's
     * and a value left out does not move.
     */
    fun withoutEchoes(
        record: RecordFacts,
        stored: RecordFacts? = null,
        keepPin: Boolean = false,
    ): RecordFacts {
        // The old rule keeps none of the new rule's own values (old-rule plan 3.2).
        if (era(banner(record)) == Era.BEFORE) {
            return record.copy(
                entries = record.entries.map { EntryFacts(it.studentId) },
                ownHalfFailures = null,
                ownChoice = false,
                frozenHalfFailures = null,
            )
        }
        val snapshot = stored?.takeIf { keepPin }
        val computed =
            evaluate(
                record.copy(
                    entries = record.entries.map { EntryFacts(it.studentId) },
                    ownHalfFailures = null,
                    ownChoice = false,
                    frozenHalfFailures = null,
                ),
            )
        val ruleHalfFailures = if (snapshot != null) snapshot.frozenHalfFailures else computed.derivedHalfFailures
        return record.copy(
            entries =
                record.entries.zip(computed.entries).mapIndexed { i, (own, computedEntry) ->
                    val before = stored?.entries?.getOrNull(i)?.takeIf { it.studentId == own.studentId }
                    // An entry the member had changed keeps no frozen tag: an echo of their tag stays theirs.
                    val rule = snapshot?.entries?.getOrNull(i)?.frozenTag ?: computedEntry.tag
                    val echoOfOwn = before?.ownTag != null && own.ownTag == before.ownTag
                    EntryFacts(
                        own.studentId,
                        own.ownTag.takeUnless { it == rule && !echoOfOwn },
                        rule.takeIf { record.ownChoice },
                    )
                },
            ownHalfFailures = record.ownHalfFailures.takeUnless { it == (ruleHalfFailures ?: 0) },
            frozenHalfFailures = ruleHalfFailures.takeIf { record.ownChoice },
        )
    }

    /** Every record, in pull order. */
    fun evaluate(): List<Evaluation> = ordered.map(::evaluate)

    private fun evaluate(record: RecordFacts): Evaluation {
        val banner = banner(record)
        val era = era(banner)
        if (era == Era.BEFORE) return oldRule(record, banner)
        val stacked = hasStack(banner)
        val prefill = prefill(record.bannerId, record.createdAt)
        val start =
            if (stacked &&
                era == Era.STACKED
            ) {
                (if (record.startTyped) record.startStack else prefill.value)
            } else {
                null
            }
        val end = if (stacked) record.endStack else null
        val kinds = kinds(record, banner)
        val k = kinds.count { it == StudentKind.PICKUP }
        val n = record.pulls
        val baseReason =
            when {
                era == Era.STRADDLING -> ManualReason.STRADDLES_RULE
                banner.scope == StackScope.NONE -> ManualReason.NO_SCOPE
                banner.star3Pickups > 1 -> ManualReason.TWO_PICKUPS
                record.unnamed -> ManualReason.STUDENTS_UNNAMED
                start == null -> ManualReason.NO_START_STACK
                end == null -> ManualReason.NO_END_STACK
                else -> null
            }
        val derived = if (baseReason == null) RecruitmentPity.derive(start!!, n, end!!, k) else null
        // A pin keeps the rule's values from the time it was saved (plan 4.2).
        val derivedHalfFailures = if (record.ownChoice) record.frozenHalfFailures else derived?.halfFailures
        val ownValues =
            record.ownChoice ||
                record.entries.zip(kinds).any { (entry, kind) -> entry.ownTag != null && kind == StudentKind.PICKUP } ||
                (record.unnamed && record.ownHalfFailures != null)
        val reason =
            baseReason
                ?: ManualReason.PICKUPS_BEYOND_BOUND.takeIf { derived == null }
                ?: ManualReason.SETTING_OFF.takeIf { !pityAuto }
                ?: ManualReason.OWN_CHOICE.takeIf { ownValues }
        val mode = if (reason == null) PitySource.AUTO else PitySource.MANUAL
        var pickupIndex = 0
        val entries =
            record.entries.zip(kinds) { entry, kind ->
                if (kind != StudentKind.PICKUP) return@zip EvaluatedEntry(entry.studentId, kind, null, PitySource.AUTO)
                val computed = if (record.ownChoice) entry.frozenTag else derived?.tags?.getOrNull(pickupIndex++)
                val own = entry.ownTag.takeIf { mode == PitySource.MANUAL }
                EvaluatedEntry(
                    entry.studentId,
                    kind,
                    own ?: computed,
                    if (own !=
                        null
                    ) {
                        PitySource.MANUAL
                    } else {
                        PitySource.AUTO
                    },
                )
            }
        // A manual record with named students counts its failures from its tags (design standard 94.3);
        // a typed count stays only with the students unnamed, saved records included.
        val halfFailures =
            when {
                mode == PitySource.AUTO -> {
                    derived!!.halfFailures
                }

                !record.unnamed -> {
                    RecruitmentPity.countedHalfFailures(
                        start,
                        n,
                        end,
                        entries.filter { it.kind == StudentKind.PICKUP }.map { it.tag },
                    )
                }

                else -> {
                    record.ownHalfFailures ?: derivedHalfFailures ?: 0
                }
            }

        val warnings = mutableListOf<RecruitmentWarning>()
        if (era == Era.STACKED && stacked && banner.star3Pickups == 1 && !record.unnamed && start != null &&
            end != null
        ) {
            warnings +=
                RecruitmentPity.warnings(
                    start,
                    n,
                    end,
                    k,
                    kinds.count { it != StudentKind.PICKUP },
                    halfFailures.takeIf { mode == PitySource.MANUAL },
                )
        }
        if (stacked) warnings += acrossRecords(record, banner, era, start, end)
        return Evaluation(
            facts = record,
            startStack = start,
            endStack = end,
            prefill = prefill,
            mode = mode,
            manualReason = reason,
            entries = entries,
            derivedHalfFailures = derivedHalfFailures,
            halfFailures = halfFailures,
            warnings = warnings,
        )
    }

    /**
     * A record of a banner before the rule change (old-rule plan 3.2, 3.3): no stack, no 반천장, nothing
     * manual; every pulled copy of the pickup is 그냥 나옴. The 천장 of then is the period's exchange.
     */
    private fun oldRule(
        record: RecordFacts,
        banner: BannerFacts,
    ): Evaluation {
        val kinds = kinds(record, banner)
        return Evaluation(
            facts = record,
            startStack = null,
            endStack = null,
            prefill = StackPrefill(null, null),
            mode = PitySource.AUTO,
            manualReason = null,
            entries =
                record.entries.zip(kinds) { entry, kind ->
                    EvaluatedEntry(
                        entry.studentId,
                        kind,
                        PityTag.NATURAL.takeIf { kind == StudentKind.PICKUP },
                        PitySource.AUTO,
                    )
                },
            derivedHalfFailures = null,
            halfFailures = 0,
            warnings = emptyList(),
        )
    }

    /** What each ★3 entry of [record] is to [banner] (plan 4.1). */
    private fun kinds(
        record: RecordFacts,
        banner: BannerFacts,
    ): List<StudentKind> {
        val samePeriodPickups =
            banners.values
                .filter { it.periodId == banner.periodId && it.id != banner.id }
                .flatMap { it.pickupIds }
                .toSet()
        return record.entries.map {
            when (it.studentId) {
                in banner.pickupIds -> StudentKind.PICKUP
                in samePeriodPickups -> StudentKind.OTHER_PICKUP
                else -> StudentKind.OTHER
            }
        }
    }

    /** Plan 5.3, the warnings that look at the member's other records. */
    private fun acrossRecords(
        record: RecordFacts,
        banner: BannerFacts,
        era: Era,
        start: Int?,
        end: Int?,
    ): List<RecruitmentWarning> {
        val warnings = mutableListOf<RecruitmentWarning>()
        val previous = previous(banner.scope, record.bannerId, record.createdAt)
        val previousEnd = previous?.endStack
        if (era == Era.STACKED && record.startTyped && previousEnd != null && start != previousEnd) {
            warnings += RecruitmentWarning(WarningCode.START_STACK_DIFFERS, previous.bannerId, previousEnd)
        }
        if (previous != null) {
            val from = banner(previous).startsAt
            banners.values
                .filter {
                    it.scope == banner.scope && hasStack(it) && it.id !in recordedIds &&
                        it.startsAt.isAfter(from) && it.startsAt.isBefore(banner.startsAt)
                }.sortedWith(compareBy({ it.startsAt }, { it.id }))
                .forEach { warnings += RecruitmentWarning(WarningCode.MISSING_RECORD, it.id) }
        }
        banners.values
            .filter {
                it.periodId == banner.periodId && it.id != banner.id && it.scope == banner.scope && it.id in recordedIds
            }.sortedBy { it.id }
            .forEach { warnings += RecruitmentWarning(WarningCode.SAME_SCOPE_IN_PERIOD, it.id) }
        val otherScope = if (banner.scope == StackScope.REGULAR) StackScope.SPECIAL else StackScope.REGULAR
        // A 0 is left out: both counters read 0 right after a pickup, which is no sign of a misread.
        val other = previous(otherScope, record.bannerId, record.createdAt)?.takeIf { it.endStack != null }
        if (end != null && end != 0 && other != null && other.endStack == end) {
            warnings += RecruitmentWarning(WarningCode.OTHER_SCOPE_END, other.bannerId, end)
        }
        return warnings
    }

    /** The 모집 스택 panel (design standard 63.2): the latest record of [scope] by pull order. */
    fun latest(scope: StackScope): RecordFacts? =
        ordered.lastOrNull { banner(it).scope == scope && hasStack(banner(it)) }

    /** Plan 4.3: periods from the stack rule on give mileage tickets; earlier ones none (null). */
    fun mileageTickets(
        periodStartsAt: Instant,
        pulls: Int,
    ): Int? = if (periodStartsAt.isBefore(RecruitmentPity.STACK_START)) null else RecruitmentPity.mileageTickets(pulls)
}
