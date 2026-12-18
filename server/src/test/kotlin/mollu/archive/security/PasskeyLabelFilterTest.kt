package mollu.archive.security

import jakarta.servlet.ServletInputStream
import org.junit.jupiter.api.Test
import org.springframework.mock.web.DelegatingServletInputStream
import org.springframework.mock.web.MockFilterChain
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import tools.jackson.databind.json.JsonMapper
import java.io.ByteArrayInputStream
import java.io.FilterInputStream
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The registration body cap without a `Content-Length` (a chunked body), which the real-server test cannot send. */
class PasskeyLabelFilterTest {
    @Test
    fun `a body without a length is read only up to the cap, then 413`() {
        val sent = ByteArray(1 shl 20) { 'a'.code.toByte() }
        var read = 0L
        val counted =
            object : FilterInputStream(ByteArrayInputStream(sent)) {
                override fun read(): Int = super.read().also { if (it >= 0) read++ }

                override fun read(
                    b: ByteArray,
                    off: Int,
                    len: Int,
                ): Int = super.read(b, off, len).also { if (it > 0) read += it }
            }
        val request =
            object : MockHttpServletRequest("POST", PasskeyLabelFilter.PATH) {
                override fun getInputStream(): ServletInputStream = DelegatingServletInputStream(counted)

                override fun getContentLength(): Int = -1

                override fun getContentLengthLong(): Long = -1
            }
        val response = MockHttpServletResponse()
        val chain = MockFilterChain()

        PasskeyLabelFilter().doFilter(request, response, chain)

        assertEquals(413, response.status)
        assertEquals("application/problem+json", response.contentType)
        assertEquals(
            "passkeyTooLarge",
            JsonMapper
                .builder()
                .build()
                .readTree(response.contentAsByteArray)
                .get("code")
                .asString(),
        )
        assertNull(chain.request)
        assertTrue(read <= 65_537, "read $read bytes")
    }
}
