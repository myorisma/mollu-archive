package mollu.archive.schedule

import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.SCHEDULE_ENTRIES
import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.DSLContext
import org.jooq.JSON
import org.slf4j.LoggerFactory
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset

/** The entries of one notice as the answers show them. */
data class ScheduleNotice(
    val sourceUrl: String,
    /** `YYYY-MM-DD`. */
    val noticeDate: String,
    val region: ScheduleRegion,
    /** When it was saved; null in a preview. */
    val savedAt: Instant?,
    /** By start. */
    val entries: List<ScheduleEntryInput>,
)

data class ScheduleStudentName(
    val id: Int,
    val name: String,
)

data class ScheduleBossName(
    val key: String,
    val name: String,
)

data class ScheduleEventName(
    val id: Int,
    /** Null when the event has no Korean name (shown by its number, design standard 5.14). */
    val name: String?,
)

data class ScheduleRaidName(
    val id: Int,
    val bossName: String,
)

/**
 * The names of what the entries point at, for a table a person reads (plan 5): students and
 * bosses from the base data, events from the event schedule, multi floor raid bosses from the
 * record. Something that is not there now (a student taken out since) is missing here, and the
 * screen shows its number.
 */
data class ScheduleNames(
    val students: List<ScheduleStudentName>,
    val bosses: List<ScheduleBossName>,
    val events: List<ScheduleEventName>,
    val multiFloorRaids: List<ScheduleRaidName>,
)

/**
 * The confirmed schedule table (`schedule_entries`, plan 3.3): all the entries of one notice
 * address are replaced or deleted together.
 *
 * Reading skips the rows this app cannot use with an ERROR (plan 3.2): a confirmed entry that
 * should show must not vanish quietly, so the log mail says so.
 */
class ScheduleEntries(
    private val dsl: DSLContext,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** One readable row. */
    data class Stored(
        val sourceUrl: String,
        val noticeDate: LocalDate,
        val region: ScheduleRegion,
        val startsAt: OffsetDateTime,
        val endsAt: OffsetDateTime?,
        val afterMaintenance: Boolean,
        val details: ScheduleDetails,
        val createdAt: OffsetDateTime,
    )

    /** Every row of one transaction at a time: a save and a delete wait for each other. */
    fun lock() {
        dsl.execute("select pg_advisory_xact_lock(hashtext('schedule_entries'))")
    }

    /** Replaces the entries of [notice]'s address with its entries. Returns how many rows went. */
    fun replace(
        notice: CheckedNotice,
        now: Instant,
    ): Int {
        val removed = delete(notice.sourceUrl)
        val created = now.atOffset(ZoneOffset.UTC)
        for (entry in notice.entries) {
            dsl
                .insertInto(SCHEDULE_ENTRIES)
                .set(SCHEDULE_ENTRIES.SOURCE_URL, notice.sourceUrl)
                .set(SCHEDULE_ENTRIES.NOTICE_DATE, notice.noticeDate)
                .set(SCHEDULE_ENTRIES.REGION, notice.region.code)
                .set(SCHEDULE_ENTRIES.KIND, entry.kind.code)
                .set(SCHEDULE_ENTRIES.STARTS_AT, entry.startsAt)
                .set(SCHEDULE_ENTRIES.ENDS_AT, entry.endsAt)
                .set(SCHEDULE_ENTRIES.AFTER_MAINTENANCE, entry.afterMaintenance)
                .set(SCHEDULE_ENTRIES.DETAILS, JSON.valueOf(ScheduleJson.write(entry.details)))
                .set(SCHEDULE_ENTRIES.CREATED_AT, created)
                .execute()
        }
        return removed
    }

    /** Deletes the entries of [sourceUrl]; how many there were. */
    fun delete(sourceUrl: String): Int =
        dsl.deleteFrom(SCHEDULE_ENTRIES).where(SCHEDULE_ENTRIES.SOURCE_URL.eq(sourceUrl)).execute()

    /** The readable rows, newest notice first, then by address and start. */
    fun read(): List<Stored> =
        dsl
            .selectFrom(SCHEDULE_ENTRIES)
            .orderBy(
                SCHEDULE_ENTRIES.NOTICE_DATE.desc(),
                SCHEDULE_ENTRIES.SOURCE_URL,
                SCHEDULE_ENTRIES.STARTS_AT,
                SCHEDULE_ENTRIES.ID,
            ).fetch()
            .mapNotNull { row ->
                val kind = ScheduleKind.fromCode(row.kind!!)
                val region = ScheduleRegion.fromCode(row.region!!)
                if (kind == null || region == null) {
                    log.error(
                        "Schedule entry {} has the kind \"{}\", which this app does not know; skipped",
                        row.id,
                        row.kind!!.take(MAX_QUOTED),
                    )
                    return@mapNotNull null
                }
                val details =
                    try {
                        ScheduleJson.read(kind, row.details!!.data())
                    } catch (e: UnreadableDetailsException) {
                        log.error("Schedule entry {} skipped: {}", row.id, e.message)
                        return@mapNotNull null
                    }
                Stored(
                    sourceUrl = row.sourceUrl!!,
                    noticeDate = row.noticeDate!!,
                    region = region,
                    startsAt = row.startsAt!!,
                    endsAt = row.endsAt,
                    afterMaintenance = row.afterMaintenance!!,
                    details = details,
                    createdAt = row.createdAt!!,
                )
            }

    /** The rows there are, readable or not. */
    fun count(): Int = dsl.fetchCount(SCHEDULE_ENTRIES)

    /** The names [details] point at. */
    fun names(details: List<ScheduleDetails>): ScheduleNames {
        // A 전술 대회 anchor names an event or a pickup's students too (plan 2026-12-22 3.4 "Admin").
        val anchors = details.filterIsInstance<TacticalChallengeDetails>().mapNotNull { it.anchor }
        val studentIds =
            (
                details.filterIsInstance<PickupDetails>().flatMap { it.studentIds } +
                    details.filterIsInstance<RecollectDetails>().flatMap { it.studentIds } +
                    anchors.flatMap { it.pickupStudents.orEmpty() }
            ).toSet()
        val bossKeys =
            details
                .mapNotNull {
                    when (it) {
                        is TotalAssaultDetails -> it.bossKey
                        is GrandAssaultDetails -> it.bossKey
                        else -> null
                    }
                }.toSet()
        val eventIds =
            (details.filterIsInstance<EventDetails>().mapNotNull { it.eventId } + anchors.mapNotNull { it.eventId })
                .toSet()
        val students =
            if (studentIds.isEmpty()) {
                emptyList()
            } else {
                dsl
                    .select(STUDENTS.ID, STUDENTS.NAME)
                    .from(STUDENTS)
                    .where(STUDENTS.ID.`in`(studentIds))
                    .orderBy(STUDENTS.ID)
                    .fetch { ScheduleStudentName(it.value1()!!, it.value2()!!) }
            }
        val bosses =
            if (bossKeys.isEmpty()) {
                emptyList()
            } else {
                dsl
                    .select(BOSSES.KEY, BOSSES.NAME)
                    .from(BOSSES)
                    .where(BOSSES.KEY.`in`(bossKeys))
                    .orderBy(BOSSES.KEY)
                    .fetch { ScheduleBossName(it.value1()!!, it.value2()!!) }
            }
        val events =
            if (eventIds.isEmpty()) {
                emptyList()
            } else {
                // One name per event, the same in every run row (plan 3.4). A rerun's own ID
                // (10844) is answered under that ID with its event's name (844's).
                val found =
                    dsl
                        .selectDistinct(GAME_EVENTS.EVENT_ID, GAME_EVENTS.NAME)
                        .from(GAME_EVENTS)
                        .where(GAME_EVENTS.EVENT_ID.`in`(eventIds.map(EventIds::eventIdOf)))
                        .fetch()
                        .groupBy({ it.value1()!! }, { it.value2()?.takeIf(String::isNotEmpty) })
                        .mapValues { (_, names) -> names.firstOrNull { it != null } }
                eventIds
                    .sorted()
                    .mapNotNull { id ->
                        val event = EventIds.eventIdOf(id)
                        if (event in found) ScheduleEventName(id, found[event]) else null
                    }
            }
        val raids =
            details
                .filterIsInstance<MultiFloorRaidDetails>()
                .mapNotNull { raid ->
                    raid.multiFloorRaidId?.let { id -> raid.bossName?.let { ScheduleRaidName(id, it) } }
                }.distinctBy { it.id }
                .sortedBy { it.id }
        return ScheduleNames(students, bosses, events, raids)
    }

    private companion object {
        const val MAX_QUOTED = 40
    }
}

/** The answer's entry of a stored or checked one. */
fun entryView(
    startsAt: OffsetDateTime,
    endsAt: OffsetDateTime?,
    afterMaintenance: Boolean,
    details: ScheduleDetails,
): ScheduleEntryInput = ScheduleEntryInput.of(kstText(startsAt), endsAt?.let(::kstText), afterMaintenance, details)
