package mollu.archive.recruitment

import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.RECRUITMENT_BANNERS
import mollu.archive.schedule.EventIds
import mollu.archive.security.AuthClock
import org.jooq.DSLContext
import org.slf4j.LoggerFactory
import org.springframework.core.io.DefaultResourceLoader
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import java.time.ZoneOffset

/**
 * The one-off event fill (old rule and banner pictures plan 4.3a): the import skips loaded notices,
 * so the event runs read into the banner file reach a loaded database only through this. For each
 * row with `eventChecked` and an event, it sets `event_id` on the banner of the same source notice and
 * students where that is null. It never overwrites, and a run again changes nothing. Sends no request.
 */
@Component
class RecruitmentEventFill(
    private val dsl: DSLContext,
    private val clock: AuthClock,
    private val records: RecruitmentService,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    data class Counts(
        val filled: Int = 0,
        val unchanged: Int = 0,
        val conflict: Int = 0,
        val unknownEvent: Int = 0,
        val notFound: Int = 0,
    )

    /**
     * The CLI (`fill-recruitment-events`): exit 0 when the file was read and the run finished (also with
     * 0 filled or with conflicts), 1 otherwise.
     */
    @Transactional
    fun run(location: String = RecruitmentBannerImport.LOCATION): Int {
        val rows =
            try {
                RecruitmentBannerImport
                    .parse(DefaultResourceLoader().getResource(location).inputStream.use { it.readBytes() })
                    .banners
            } catch (e: Exception) {
                log.error("Recruitment banner file {} cannot be read: {}", location, e.message)
                return ImportResult.EXIT_FAILED
            }
        val c = fill(rows)
        log.info(
            "Recruitment banner events: filled {}, unchanged {}, conflict {}, unknownEvent {}, notFound {}",
            c.filled,
            c.unchanged,
            c.conflict,
            c.unknownEvent,
            c.notFound,
        )
        return 0
    }

    @Transactional
    fun fill(rows: List<RecruitmentBannerRow>): Counts {
        records.lockBannersForChange()
        val checked = rows.filter { it.eventChecked && it.event != null }
        // `event_id` has no foreign key: an ID is known when its event has any run in `game_events`.
        val known =
            dsl
                .selectDistinct(GAME_EVENTS.EVENT_ID)
                .from(GAME_EVENTS)
                .where(GAME_EVENTS.EVENT_ID.`in`(checked.map { EventIds.eventIdOf(it.event!!) }))
                .fetchSet { it.value1() }
        val now = clock.now().atOffset(ZoneOffset.UTC)
        var c = Counts()
        for (row in checked) {
            val event = row.event!!
            val banner =
                dsl
                    .select(RECRUITMENT_BANNERS.ID, RECRUITMENT_BANNERS.EVENT_ID)
                    .from(RECRUITMENT_BANNERS)
                    .where(
                        RECRUITMENT_BANNERS.SOURCE_URL.eq(row.source),
                        RECRUITMENT_BANNERS.PICKUP_STUDENT_ID.eq(row.students.first()),
                        RECRUITMENT_BANNERS.SECOND_PICKUP_STUDENT_ID.isNotDistinctFrom(row.students.getOrNull(1)),
                    ).fetchOne()
            val stored = banner?.value2()
            c =
                when {
                    banner == null -> {
                        c.copy(notFound = c.notFound + 1)
                    }

                    stored == event -> {
                        c.copy(unchanged = c.unchanged + 1)
                    }

                    stored != null -> {
                        log.warn("Banner {} has event {}, the file {}: left as it is", banner.value1(), stored, event)
                        c.copy(conflict = c.conflict + 1)
                    }

                    EventIds.eventIdOf(event) !in known -> {
                        log.warn("Banner {}: event {} is not in game_events, left empty", banner.value1(), event)
                        c.copy(unknownEvent = c.unknownEvent + 1)
                    }

                    else -> {
                        dsl
                            .update(RECRUITMENT_BANNERS)
                            .set(RECRUITMENT_BANNERS.EVENT_ID, event)
                            .set(RECRUITMENT_BANNERS.UPDATED_AT, now)
                            .where(RECRUITMENT_BANNERS.ID.eq(banner.value1()))
                            .execute()
                        c.copy(filled = c.filled + 1)
                    }
                }
        }
        return c
    }
}
