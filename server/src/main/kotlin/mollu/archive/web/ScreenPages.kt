package mollu.archive.web

import mollu.archive.event.EventService
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.tactic.TacticRules
import mollu.archive.tactic.Visibility
import org.jooq.DSLContext
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import java.time.Instant

/** What the server answers for a screen address (plan 2026-12-31-search-opening, section 2). */
enum class ScreenAnswer {
    /** 200; a search engine may index it once the switch is open. */
    OPEN,

    /** 200, never indexed: a real screen that is not for search. */
    CLOSED,

    /** 404: no such screen, or no such student, boss, event or tactic. The page still goes out. */
    UNKNOWN,
}

/**
 * The screen's addresses: every route of the screen's router (`web/src/App.tsx`), and what each
 * answers. Nothing is open unless it is listed here as open, so a new screen is 404 until it is
 * added (screenTable.test.ts holds this table to the routes).
 *
 * Addresses keep their upper and lower case, as the router does; closing slashes are dropped, as
 * the screen's tidied path does. An id is matched in the form the API gives it: `/students/010`
 * is unknown.
 */
@Component
class ScreenPages(
    private val dsl: DSLContext,
    private val events: EventService,
) {
    private class Row(
        pattern: String,
        val answer: (List<String>) -> ScreenAnswer,
    ) {
        private val segments = pattern.split('/').drop(1)

        /** The values of the `{…}` segments, or null when [path] is not this row's. */
        fun match(path: List<String>): List<String>? {
            if (path.size != segments.size) return null
            val values = mutableListOf<String>()
            for ((segment, part) in segments.zip(path)) {
                if (segment.startsWith('{')) {
                    if (part.isEmpty()) return null
                    values += part
                } else if (segment != part) {
                    return null
                }
            }
            return values
        }
    }

    private val open = { _: List<String> -> ScreenAnswer.OPEN }
    private val closed = { _: List<String> -> ScreenAnswer.CLOSED }

    // The first row that matches answers: a fixed address before the id beside it.
    private val table =
        listOf(
            Row("/", open),
            Row("/future", open),
            Row("/me", closed),
            Row("/me/tactics", closed),
            Row("/me/students", closed),
            Row("/me/recruitment", closed),
            Row("/me/recruitment/new", closed),
            Row("/me/recruitment/{bannerId}", closed),
            Row("/me/raids", closed),
            Row("/guides/recruitment", open),
            Row("/terms", open),
            Row("/privacy", open),
            Row("/inquiry", closed),
            Row("/references", open),
            Row("/news", open),
            Row("/raids", open),
            Row("/bosses", open),
            Row("/raids/{bossKey}") { (key) -> found(dsl.fetchExists(BOSSES, BOSSES.KEY.eq(key))) },
            Row("/stories/events", open),
            // On to the newest event's simulator.
            Row("/stories/events/treasure", closed),
            Row("/coupons", open),
            Row("/stories/events/{eventId}") { (id) -> event(id) },
            // A tool, whose presets only the screen knows: closed for every event that exists.
            Row("/stories/events/{eventId}/treasure") { (id) ->
                if (event(id) == ScreenAnswer.UNKNOWN) ScreenAnswer.UNKNOWN else ScreenAnswer.CLOSED
            },
            Row("/students", open),
            Row("/students/{studentId}") { (id) ->
                if (!ID.matches(
                        id,
                    )
                ) {
                    ScreenAnswer.UNKNOWN
                } else {
                    found(dsl.fetchExists(STUDENTS, STUDENTS.ID.eq(id.toInt())))
                }
            },
            Row("/tactics", open),
            Row("/tactics/new", closed),
            Row("/tactics/{publicId}") { (id) -> tactic(id) },
            Row("/tactics/{publicId}/edit", closed),
            Row("/tactics/{publicId}/preview", closed),
            Row("/tactics/{publicId}/popup", closed),
            Row("/admin/base-data", closed),
            Row("/admin/schedule", closed),
            Row("/admin/card-pictures", closed),
            Row("/admin/gimmicks", closed),
            Row("/admin/gimmick-proposals", closed),
            Row("/admin/inquiries", closed),
            Row("/admin/reports", closed),
            Row("/admin/settings", closed),
            Row("/stories/main", open),
        )

    /** The answer for [path], the decoded path without the query. */
    fun answer(path: String): ScreenAnswer {
        val parts = (path.trimEnd('/').ifEmpty { "/" }).split('/').drop(1)
        for (row in table) {
            val values = row.match(parts) ?: continue
            // Without the database the page still goes out: as a closed one, with the general head.
            return try {
                row.answer(values)
            } catch (error: RuntimeException) {
                // No stack trace: with the database down every guest page would print one.
                log.warn("Could not look up the screen address {}: {}", path, error.toString())
                ScreenAnswer.CLOSED
            }
        }
        return ScreenAnswer.UNKNOWN
    }

    private fun found(exists: Boolean) = if (exists) ScreenAnswer.OPEN else ScreenAnswer.UNKNOWN

    /** Open with a name, the one the API gives; without one the screen titles it 「이벤트 7」, so closed. */
    private fun event(id: String): ScreenAnswer {
        if (!ID.matches(id)) return ScreenAnswer.UNKNOWN
        val runs = events.openedRuns(id.toInt(), Instant.now()) ?: return ScreenAnswer.UNKNOWN
        val name = runs.firstNotNullOfOrNull { it.name }
        return if (name.isNullOrBlank()) ScreenAnswer.CLOSED else ScreenAnswer.OPEN
    }

    /**
     * By the API's rule for a guest ([TacticRules.readableBy]): public is open, shared by link is
     * closed, and private, hidden or deleted is unknown, so the status does not tell it exists.
     */
    private fun tactic(publicId: String): ScreenAnswer =
        when (
            dsl
                .select(TACTICS.VISIBILITY)
                .from(TACTICS)
                .where(TACTICS.PUBLIC_ID.eq(publicId), TacticRules.readableBy(null))
                .fetchOne(TACTICS.VISIBILITY)
        ) {
            null -> ScreenAnswer.UNKNOWN
            Visibility.PUBLIC.code -> ScreenAnswer.OPEN
            else -> ScreenAnswer.CLOSED
        }

    private companion object {
        val log = LoggerFactory.getLogger(ScreenPages::class.java)

        /** A student or event id as the API writes it: no sign, no zeros in front. */
        val ID = Regex("[1-9][0-9]{0,8}")
    }
}
