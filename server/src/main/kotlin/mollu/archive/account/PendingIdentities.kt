package mollu.archive.account

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpSession
import mollu.archive.security.AuthClock
import mollu.archive.security.AuthProperties
import org.springframework.stereotype.Component

/** A provider's login that waits in the session for sign-up or for agreeing to new terms. */
data class PendingIdentity(
    val provider: Provider,
    val subject: String,
    val reason: PendingReason,
) {
    // The subject stays out of logs and error messages.
    override fun toString(): String = "PendingIdentity(provider=${provider.code}, reason=${reason.code})"
}

/**
 * The pending login in the session (plan step 5, section 5). Someone who has not signed up is not
 * logged in (spec 10, step 5, caution 3): their session holds an empty login and these four plain
 * attributes, never a class of ours.
 *
 * It ends [AuthProperties.pendingTimeout] after it was made, even when a screen keeps the session
 * alive by asking for the sign-up state.
 */
@Component
class PendingIdentities(
    private val clock: AuthClock,
    private val properties: AuthProperties,
) {
    /** The pending login of this request's session, or null. Never makes a session. */
    fun get(request: HttpServletRequest): PendingIdentity? {
        val session = request.getSession(false) ?: return null
        val expiresAt = session.getAttribute(EXPIRES_AT) as? Long ?: return null
        val provider = (session.getAttribute(PROVIDER) as? String)?.let(Provider::fromCode)
        val subject = session.getAttribute(SUBJECT) as? String
        val reason = (session.getAttribute(REASON) as? String)?.let(PendingReason::fromCode)
        if (provider == null || subject == null || reason == null || clock.now().toEpochMilli() >= expiresAt) {
            clear(session)
            return null
        }
        return PendingIdentity(provider, subject, reason)
    }

    /**
     * Keeps [identity] in the session, replacing an earlier one, and gives the session the same
     * limit. The caller has emptied the session's login.
     */
    fun put(
        request: HttpServletRequest,
        identity: PendingIdentity,
    ) {
        val session = request.getSession(true)
        session.setAttribute(PROVIDER, identity.provider.code)
        session.setAttribute(SUBJECT, identity.subject)
        session.setAttribute(REASON, identity.reason.code)
        session.setAttribute(EXPIRES_AT, clock.now().plus(properties.pendingTimeout).toEpochMilli())
        session.maxInactiveInterval = Math.toIntExact(properties.pendingTimeout.toSeconds())
    }

    /** The names of the pending attributes this request's session lacks (all with no session). Never makes a session. */
    fun missingAttributes(request: HttpServletRequest): List<String> {
        val session = request.getSession(false) ?: return ATTRIBUTES
        return ATTRIBUTES.filter { session.getAttribute(it) == null }
    }

    fun clear(request: HttpServletRequest) {
        request.getSession(false)?.let(::clear)
    }

    private fun clear(session: HttpSession) {
        ATTRIBUTES.forEach(session::removeAttribute)
    }

    companion object {
        /** [Provider.code] (`String`). */
        const val PROVIDER = "mollu.pending.provider"

        /** The provider's subject (`String`). */
        const val SUBJECT = "mollu.pending.subject"

        /** [PendingReason.code] (`String`). */
        const val REASON = "mollu.pending.reason"

        /** Epoch milliseconds (`Long`); the pending login is gone from then on. */
        const val EXPIRES_AT = "mollu.pending.expiresAt"

        private val ATTRIBUTES = listOf(PROVIDER, SUBJECT, REASON, EXPIRES_AT)
    }
}
