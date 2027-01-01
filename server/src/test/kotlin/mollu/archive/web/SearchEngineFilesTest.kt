package mollu.archive.web

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticRepository
import mollu.archive.tactic.TacticTestData
import mollu.archive.tactic.Visibility
import org.hamcrest.Matchers.containsString
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.MediaType
import org.springframework.test.context.TestPropertySource
import org.springframework.test.web.servlet.get
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * `robots.txt` and `/sitemap.xml` by the switch (plan 2026-12-31-search-opening, section 5, S3).
 * Closed is the test settings' default; open and leaving have a context of their own.
 */
class ClosedSearchEngineFilesTest : TacticDbTest() {
    @Test
    fun `closed refuses every crawler and has no sitemap`() {
        mockMvc.get("/robots.txt").andExpect {
            status { isOk() }
            content { contentTypeCompatibleWith(MediaType.TEXT_PLAIN) }
            content { string("User-agent: *\nDisallow: /\n") }
        }
        mockMvc.get("/sitemap.xml").andExpect { status { isNotFound() } }
    }
}

@TestPropertySource(properties = ["mollu.search-engines.indexing=leaving"])
class LeavingSearchEngineFilesTest : TacticDbTest() {
    @Test
    fun `leaving lets crawlers in to see the noindex, with no sitemap`() {
        mockMvc.get("/robots.txt").andExpect {
            status { isOk() }
            content { string("User-agent: *\nAllow: /\n") }
        }
        mockMvc.get("/sitemap.xml").andExpect { status { isNotFound() } }
    }
}

@TestPropertySource(properties = ["mollu.search-engines.indexing=open"])
class OpenSearchEngineFilesTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @Test
    fun `open allows everything and names the sitemap`() {
        // The closed pages are not refused: a crawler that may not fetch one never sees its noindex.
        mockMvc.get("/robots.txt").andExpect {
            status { isOk() }
            content { string("User-agent: *\nAllow: /\nSitemap: https://mollu-archive.app/sitemap.xml\n") }
        }
    }

    @Test
    fun `the sitemap lists the open pages, with a date for tactics only`() {
        dsl.execute("truncate table game_events restart identity cascade")
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, name, created_at, updated_at) " +
                "values (971, 'first', '2026-01-01T02:00:00Z', '2026-01-15T02:00:00Z', '가짜 축제', now(), now()), " +
                "(972, 'first', '2026-01-01T02:00:00Z', '2026-01-15T02:00:00Z', null, now(), now()), " +
                "(973, 'first', '2090-01-01T02:00:00Z', '2090-01-15T02:00:00Z', '먼 이벤트', now(), now())",
        )
        // Two raid IDs of one 제약해제결전 boss: one page.
        dsl.execute(
            "insert into multi_floor_raids (raid_id, boss_key, name, armor_type, terrain) " +
                "values (990011, 'sitemap-floor', '가짜 층 보스', 'heavy', 'indoor'), " +
                "(990012, 'sitemap-floor', '가짜 층 보스', 'light', 'street')",
        )
        val author = insertMember("sitemap-author")
        val public = tactics.save(newTactic(author)).publicId
        setVisibility(public, Visibility.PUBLIC)
        dsl
            .update(TACTICS)
            .set(TACTICS.TITLE, "공개 공략")
            .set(TACTICS.UPDATED_AT, OffsetDateTime.of(2026, 12, 20, 9, 30, 0, 0, ZoneOffset.UTC))
            .where(TACTICS.PUBLIC_ID.eq(public))
            .execute()
        val link = tactics.save(newTactic(author)).publicId
        setVisibility(link, Visibility.LINK)
        val private = tactics.save(newTactic(author)).publicId

        val xml =
            mockMvc
                .get("/sitemap.xml")
                .andExpect {
                    status { isOk() }
                    content { contentTypeCompatibleWith(MediaType.APPLICATION_XML) }
                    content { string(containsString("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">")) }
                }.andReturn()
                .response
                .getContentAsString(Charsets.UTF_8)
        val urls = Regex("<loc>https://mollu-archive.app([^<]*)</loc>").findAll(xml).map { it.groupValues[1] }.toList()

        for (path in listOf("/", "/future", "/students", "/tactics", "/stories/main", "/terms")) {
            assertTrue(path in urls, path)
        }
        for (student in TacticTestData.STUDENT_ROWS) assertTrue("/students/${student.id}" in urls)
        assertTrue("/raids/${TacticTestData.ALPHA}" in urls)
        assertTrue("/raids/floor/sitemap-floor" in urls)
        for (type in listOf("shooting", "defense", "destruction", "escort")) {
            assertTrue("/raids/drill/$type" in urls, type)
        }
        assertTrue("/stories/events/971" in urls)
        assertTrue("/tactics/$public" in urls)
        // Closed or unknown: not listed.
        for (path in listOf("/me", "/inquiry", "/tactics/new", "/stories/events/972", "/stories/events/973")) {
            assertFalse(path in urls, path)
        }
        assertFalse("/tactics/$link" in urls)
        assertFalse("/tactics/$private" in urls)
        assertEquals(urls.size, urls.toSet().size)
        dsl.execute("delete from multi_floor_raids where raid_id in (990011, 990012)")
        // lastmod only for the tactic, from its last change.
        assertEquals(
            listOf("2026-12-20T09:30:00Z"),
            Regex("<lastmod>([^<]*)</lastmod>")
                .findAll(xml)
                .map {
                    it.groupValues[1]
                }.toList(),
        )
        assertTrue(
            xml.contains(
                "<url><loc>https://mollu-archive.app/tactics/$public</loc><lastmod>2026-12-20T09:30:00Z</lastmod></url>",
            ),
        )
    }
}
