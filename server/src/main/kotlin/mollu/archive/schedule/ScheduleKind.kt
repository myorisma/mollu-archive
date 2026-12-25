package mollu.archive.schedule

import mollu.archive.basedata.BaseDataCode
import mollu.archive.basedata.codeOf

/**
 * The kinds of the future schedule (plan docs/plans/2026-11-29-future-schedule.md, section 3.1).
 * This enum is the one place that spells them: the
 * `kind` columns have no check constraint (plan 3.2), so a new kind is a new constant here, its
 * details type and the screen, without a migration.
 */
enum class ScheduleKind(
    override val code: String,
) : BaseDataCode {
    MAIN_STORY("main_story"),
    EVENT("event"),
    TIME_ATTACK("time_attack"),
    TOTAL_ASSAULT("total_assault"),
    GRAND_ASSAULT("grand_assault"),
    MULTI_FLOOR_RAID("multi_floor_raid"),
    PICKUP("pickup"),
    RECOLLECT("recollect"),
    TACTICAL_CHALLENGE("tactical_challenge"),
    MAINTENANCE("maintenance"),
    CAMPAIGN("campaign"),
    OTHER("other"),
    ;

    companion object {
        fun fromCode(code: String): ScheduleKind? = codeOf<ScheduleKind>(code)
    }
}

/** `game_events.run_type` and an event's `runType`: the original, a rerun or the permanent opening. */
enum class EventRunType(
    override val code: String,
) : BaseDataCode {
    FIRST("first"),
    RERUN("rerun"),
    PERMANENT("permanent"),
    ;

    companion object {
        fun fromCode(code: String): EventRunType? = codeOf<EventRunType>(code)
    }
}

/** A `campaign` entry's area (spec 6.2 v1.283; the codes of the input format). */
enum class CampaignArea(
    override val code: String,
) : BaseDataCode {
    MISSION_NORMAL("mission_normal"),
    MISSION_HARD("mission_hard"),
    BOUNTY("bounty"),
    COMMISSION("commission"),
    SCHEDULE("schedule"),
    SCRIMMAGE("scrimmage"),
    ACCOUNT_EXP("account_exp"),
}

/** A pickup's `runType`: the student's first pickup in that region, or a later one. */
enum class PickupRunType(
    override val code: String,
) : BaseDataCode {
    FIRST("first"),
    RERUN("rerun"),
}

/** A `recollect` run's recruitment (plan 4.8): 리콜렉트 모집 or 앙코르 모집. */
enum class RecollectMode(
    override val code: String,
) : BaseDataCode {
    RECOLLECT("recollect"),
    ENCORE("encore"),
}

/** The kind of a time attack (`raids.min.json` `TimeAttack[].DungeonType`). */
enum class DungeonType(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    SHOOTING("shooting", "Shooting"),
    DEFENSE("defense", "Defense"),
    DESTRUCTION("destruction", "Destruction"),
    ESCORT("escort", "Escort"),
    ;

    companion object {
        fun fromSchaleDb(value: String): DungeonType? = entries.firstOrNull { it.schaleDb == value }
    }
}
