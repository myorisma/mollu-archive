package mollu.archive.home

import org.jooq.DSLContext
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.time.Instant
import kotlin.test.assertEquals

/**
 * `GET /api/v1/home` `officialMarks` (spec 8, 11.1, design standard 74.2): the `ui_icons` rows of
 * kind `brand`, each address null on its own, all null under a `brand/` takedown flag. Made-up keys
 * only; no file is read.
 */
@SpringBootTest
@AutoConfigureMockMvc
class OfficialMarksApiTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var home: HomeService

    @Autowired
    lateinit var mockMvc: MockMvc

    @BeforeEach
    @AfterEach
    fun emptyRows() {
        dsl.execute("truncate table operation_flags")
        dsl.execute(
            "update ui_icons set storage_key = null, source_url = null, copied_from = null, taken_down = false " +
                "where kind = 'brand'",
        )
    }

    private fun marks() = home.home(Instant.parse("2026-12-22T00:00:00Z")).officialMarks

    private fun store(code: String) =
        dsl.execute(
            "update ui_icons set storage_key = 'brand/$code-0123456789ab.png' where kind = 'brand' and code = '$code'",
        )

    @Test
    fun `with no file stored every mark is null, and the object is still there`() {
        assertEquals(HomeOfficialMarks(null, null, null), marks())
        mockMvc.get("/api/v1/home").andExpect {
            status { isOk() }
            jsonPath("$.officialMarks") { exists() }
            jsonPath("$.officialMarks.xBlackUrl") { value(null) }
            jsonPath("$.officialMarks.xWhiteUrl") { value(null) }
            jsonPath("$.officialMarks.youtubeUrl") { value(null) }
        }
    }

    @Test
    fun `each mark is set or null on its own`() {
        store("youtube")
        assertEquals(HomeOfficialMarks(null, null, "/images/brand/youtube-0123456789ab.png"), marks())

        store("x-black")
        store("x-white")
        assertEquals(
            HomeOfficialMarks(
                "/images/brand/x-black-0123456789ab.png",
                "/images/brand/x-white-0123456789ab.png",
                "/images/brand/youtube-0123456789ab.png",
            ),
            marks(),
        )

        // One row taken down: that mark alone is null.
        dsl.execute("update ui_icons set taken_down = true where kind = 'brand' and code = 'x-white'")
        assertEquals(
            HomeOfficialMarks("/images/brand/x-black-0123456789ab.png", null, "/images/brand/youtube-0123456789ab.png"),
            marks(),
        )
    }

    @Test
    fun `a takedown flag on brand makes every mark null on the next request, and a ui flag does not`() {
        listOf("x-black", "x-white", "youtube").forEach { store(it) }
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'ui/', 'test', now())",
        )
        assertEquals("/images/brand/youtube-0123456789ab.png", marks().youtubeUrl)

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'brand/', 'test', now())",
        )
        assertEquals(HomeOfficialMarks(null, null, null), marks())
        mockMvc.get("/api/v1/home").andExpect {
            jsonPath("$.officialMarks.youtubeUrl") { value(null) }
        }
    }
}
