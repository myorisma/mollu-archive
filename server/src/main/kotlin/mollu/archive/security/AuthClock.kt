package mollu.archive.security

import org.springframework.stereotype.Component
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * The time and the current terms version, for everything about accounts (plan step 5, section 9).
 * One bean, so that a test can move the time (a pending sign-up's 30 minutes, a member's absolute
 * limit) and raise the terms version without a context of its own.
 */
@Component
class AuthClock(
    private val properties: AuthProperties,
) {
    /** Now, to the microsecond PostgreSQL keeps: a time read back is the time written. */
    fun now(): Instant = Instant.now().truncatedTo(ChronoUnit.MICROS)

    /** The terms version a member agrees to now ([AuthProperties.termsVersion]). */
    fun termsVersion(): Int = properties.termsVersion
}
