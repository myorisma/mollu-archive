package mollu.archive.web

import org.junit.jupiter.api.Test
import org.springframework.mock.web.MockFilterChain
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import kotlin.test.assertEquals

/** The three values of the switch (plan 2026-12-31-search-opening, section 2), on made-up answers. */
class NoIndexFilterTest {
    private val answers =
        mapOf("/open" to ScreenAnswer.OPEN, "/closed" to ScreenAnswer.CLOSED, "/unknown" to ScreenAnswer.UNKNOWN)

    /** The status and the `X-Robots-Tag` of [path] with the switch at [indexing]. */
    private fun answer(
        indexing: Indexing,
        path: String,
        method: String = "GET",
    ): Pair<Int, String?> {
        val response = MockHttpServletResponse()
        NoIndexFilter(indexing) { ScreenPage(answers.getValue(it)) }
            .doFilter(MockHttpServletRequest(method, path), response, MockFilterChain())
        return response.status to response.getHeader("X-Robots-Tag")
    }

    private val noindex = "noindex, nofollow"

    @Test
    fun `closed keeps every answer out of the index`() {
        assertEquals(200 to noindex, answer(Indexing.CLOSED, "/open"))
        assertEquals(200 to noindex, answer(Indexing.CLOSED, "/closed"))
        assertEquals(404 to noindex, answer(Indexing.CLOSED, "/unknown"))
        assertEquals(200 to noindex, answer(Indexing.CLOSED, "/api/v1/health"))
    }

    @Test
    fun `open lets only the open screens in`() {
        assertEquals(200 to null, answer(Indexing.OPEN, "/open"))
        assertEquals(200 to null, answer(Indexing.OPEN, "/open", "HEAD"))
        assertEquals(200 to noindex, answer(Indexing.OPEN, "/closed"))
        assertEquals(404 to noindex, answer(Indexing.OPEN, "/unknown"))
        // Not a screen: the API, files, and a write to a screen's address.
        assertEquals(200 to noindex, answer(Indexing.OPEN, "/api/v1/health"))
        assertEquals(200 to noindex, answer(Indexing.OPEN, "/robots.txt"))
        assertEquals(200 to noindex, answer(Indexing.OPEN, "/open", "POST"))
    }

    @Test
    fun `leaving keeps every answer out of the index again`() {
        assertEquals(200 to noindex, answer(Indexing.LEAVING, "/open"))
        assertEquals(200 to noindex, answer(Indexing.LEAVING, "/closed"))
        assertEquals(404 to noindex, answer(Indexing.LEAVING, "/unknown"))
    }
}
