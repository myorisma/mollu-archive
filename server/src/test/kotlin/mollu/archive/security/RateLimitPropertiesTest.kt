package mollu.archive.security

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

/** The limits' scale only widens them (tests and e2e run at 1000): 0 or less would refuse every request. */
class RateLimitPropertiesTest {
    @Test
    fun `the scale is 1 or more`() {
        assertEquals(1, RateLimitProperties().scale)
        assertEquals(1000, RateLimitProperties(1000).scale)
        assertThrows<IllegalArgumentException> { RateLimitProperties(0) }
        assertThrows<IllegalArgumentException> { RateLimitProperties(-1) }
    }
}
