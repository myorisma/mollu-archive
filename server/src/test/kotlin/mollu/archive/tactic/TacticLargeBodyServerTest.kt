package mollu.archive.tactic

import mollu.archive.security.FAKE_SUBJECT_PREFIX
import mollu.archive.security.GoogleLoginTest
import mollu.archive.tactic.document.TacticJson
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * A body over the parser's 1 MiB limit through the real server (Tomcat), not MockMvc. After the
 * answer Tomcat reads and throws away the rest of the body only up to
 * `server.tomcat.max-swallow-size`, and past it drops the connection before the end of the chunked
 * answer. With the default 2 MiB a 5 MiB body got a cut answer instead of `tooLarge` (spec 6.5-8).
 */
class TacticLargeBodyServerTest : GoogleLoginTest() {
    @Test
    fun `a body far over 1 MiB gets the whole tooLarge answer`() {
        setSignupOpen(true)
        val browser = browser()
        browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}large-body")
        signUp(browser).let { assertEquals(200, it.status, it.toString()) }

        for (size in listOf(TacticJson.MAX_REQUEST_LENGTH + 1024, FAR_OVER)) {
            val reply = browser.send("POST", "/api/v1/tactics", bodyOf(size))
            assertEquals(400, reply.status, "$size: $reply")
            assertTrue(
                reply.headers
                    .firstValue("Content-Type")
                    .orElse("")
                    .startsWith("application/problem+json"),
                reply.headers.toString(),
            )
            val answer = reply.json
            assertEquals("tacticRejected", answer["code"].asString())
            assertEquals(listOf("tooLarge"), answer["errors"].values().map { it["reason"].asString() })
        }
    }

    private companion object {
        /** Over 1 MiB plus Tomcat's default swallow limit of 2 MiB. */
        const val FAR_OVER = 5 * 1024 * 1024

        /** A create body of about [size] bytes, made long by white space before it. */
        fun bodyOf(size: Int): String =
            " ".repeat(size) +
                """{"bossKey":"alpha","content":"total_assault","terrain":"outdoor","armorType":"heavy",""" +
                """"difficulty":"insane"}"""
    }
}
