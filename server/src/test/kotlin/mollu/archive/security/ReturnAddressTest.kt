package mollu.archive.security

import org.junit.jupiter.api.Test
import org.springframework.mock.web.MockHttpServletRequest
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The return address check and its flag (spec 8 "Return address check", spec 14 item 70). */
class ReturnAddressTest {
    @Test
    fun `a path of this site passes as it is`() {
        for (path in listOf("/", "/tactics/abc", "/tactics?raid=3&sort=likes", "/me#passkeys", "/%EA%B0%80")) {
            assertEquals(path, ReturnAddress.check(path))
        }
    }

    @Test
    fun `anything that could leave the site becomes home`() {
        val refused =
            listOf(
                null,
                "",
                "tactics",
                "//evil.example",
                "//evil.example/path",
                "/\\evil.example",
                "/tactics\\..\\x",
                "http://evil.example",
                "https://evil.example/",
                "javascript:alert(1)",
                "/tactics abc",
                "/tactics\tabc",
                "/tactics\nLocation: x",
                "/" + "a".repeat(2048),
                "/%zz",
            )
        for (value in refused) {
            assertEquals("/", ReturnAddress.check(value), "for $value")
        }
    }

    @Test
    fun `the flag goes after the query and before the fragment, replacing an old one`() {
        assertEquals("/?login=signup", ReturnAddress.withFlag("/", LoginFlag.SIGNUP))
        assertEquals("/tactics/abc?login=error", ReturnAddress.withFlag("/tactics/abc", LoginFlag.ERROR))
        assertEquals(
            "/tactics?raid=3&login=consent#top",
            ReturnAddress.withFlag("/tactics?login=signup&raid=3#top", LoginFlag.CONSENT),
        )
        assertEquals("/tactics?raid=3", ReturnAddress.withFlag("/tactics?raid=3&login=error", null))
        assertEquals("/?login=cancelled", ReturnAddress.withFlag("//evil.example", LoginFlag.CANCELLED))
    }

    @Test
    fun `the remembered address is checked, and taken once`() {
        val request = MockHttpServletRequest()
        request.setParameter(ReturnAddress.PARAMETER, "//evil.example")
        ReturnAddress.remember(request)
        assertEquals("/", ReturnAddress.take(request))

        request.setParameter(ReturnAddress.PARAMETER, "/tactics/abc")
        ReturnAddress.remember(request)
        assertEquals("/tactics/abc", ReturnAddress.take(request))
        assertNull(request.getSession(false)!!.getAttribute(ReturnAddress.SESSION_ATTRIBUTE))
        assertEquals("/", ReturnAddress.take(request))
        assertEquals("/", ReturnAddress.take(MockHttpServletRequest()))
    }
}
