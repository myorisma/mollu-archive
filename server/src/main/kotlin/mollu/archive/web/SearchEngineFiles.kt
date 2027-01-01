package mollu.archive.web

import mollu.archive.event.EventService
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.MULTI_FLOOR_RAIDS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.schedule.DungeonType
import mollu.archive.tactic.TacticRules
import org.jooq.DSLContext
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.util.HtmlUtils
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * `robots.txt` and `/sitemap.xml`, by the switch (plan 2026-12-31-search-opening, section 5, S3).
 *
 * - closed: `robots.txt` refuses every crawler, as before the opening; no sitemap.
 * - open: everything allowed, and the sitemap named. The closed pages are not refused there: a
 *   crawler that may not fetch a page never sees its `noindex`. The API is not refused either, as
 *   the screens load their data from it.
 * - leaving: everything allowed, so that crawlers see every page's `noindex`; no sitemap.
 */
@RestController
class SearchEngineFiles(
    private val properties: SearchEngineProperties,
    private val pages: ScreenPages,
    private val dsl: DSLContext,
    private val events: EventService,
) {
    // No produces: a crawler asking with any Accept header gets the file.
    @GetMapping("/robots.txt")
    fun robots(): ResponseEntity<String> = ResponseEntity.ok().contentType(MediaType.TEXT_PLAIN).body(robotsText())

    private fun robotsText(): String =
        when (properties.indexing) {
            Indexing.CLOSED -> "User-agent: *\nDisallow: /\n"
            Indexing.OPEN -> "User-agent: *\nAllow: /\nSitemap: ${ScreenHead.SITE_URL}/sitemap.xml\n"
            Indexing.LEAVING -> "User-agent: *\nAllow: /\n"
        }

    /**
     * The open pages of the screen table, made from the database when asked for. `lastmod` only for
     * tactics, from their last change; elsewhere there is no honest date. One file holds up to
     * 50,000 addresses, far more than the site has.
     */
    @GetMapping("/sitemap.xml")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun sitemap(): ResponseEntity<String> {
        if (properties.indexing != Indexing.OPEN) return ResponseEntity.notFound().build()
        val now = Instant.now()
        val urls: List<Pair<String, Instant?>> =
            pages.openFixedPaths().map { it to null } +
                dsl.select(STUDENTS.ID).from(STUDENTS).orderBy(STUDENTS.ID).fetch(STUDENTS.ID).map {
                    "/students/$it" to
                        null
                } +
                dsl
                    .select(BOSSES.KEY)
                    .from(BOSSES)
                    .orderBy(BOSSES.KEY)
                    .fetch(BOSSES.KEY)
                    .map { "/raids/$it" to null } +
                dsl
                    .selectDistinct(MULTI_FLOOR_RAIDS.BOSS_KEY)
                    .from(MULTI_FLOOR_RAIDS)
                    .orderBy(MULTI_FLOOR_RAIDS.BOSS_KEY)
                    .fetch(MULTI_FLOOR_RAIDS.BOSS_KEY)
                    .map { "/raids/floor/$it" to null } +
                DungeonType.entries.map { "/raids/drill/${it.code}" to null } +
                events.list(now).events.filter { !it.name.isNullOrBlank() }.map {
                    "/stories/events/${it.eventId}" to
                        null
                } +
                dsl
                    .select(TACTICS.PUBLIC_ID, TACTICS.UPDATED_AT)
                    .from(TACTICS)
                    .where(TacticRules.listed)
                    .orderBy(TACTICS.PUBLIC_ID)
                    .fetch()
                    .map { "/tactics/${it.value1()}" to it.value2()!!.toInstant().truncatedTo(ChronoUnit.SECONDS) }
        val body =
            buildString {
                append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
                append("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n")
                for ((path, lastmod) in urls) {
                    append(
                        "<url><loc>",
                    ).append(HtmlUtils.htmlEscape(ScreenHead.SITE_URL + path, "UTF-8")).append("</loc>")
                    if (lastmod != null) append("<lastmod>").append(lastmod).append("</lastmod>")
                    append("</url>\n")
                }
                append("</urlset>\n")
            }
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_XML).body(body)
    }
}
