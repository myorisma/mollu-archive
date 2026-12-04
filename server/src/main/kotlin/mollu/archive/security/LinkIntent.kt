package mollu.archive.security

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpSession
import mollu.archive.account.Provider
import java.time.Duration
import java.time.Instant

/**
 * A member's link of a social account under way (spec 8 `POST /me/identities/{provider}/link`,
 * spec 10 step 13, caution 2). The start records it in the member's session; the provider's round
 * trip then attaches the account to that member instead of signing in. It holds the provider, the
 * member and an expiry time, and is erased after one use.
 *
 * Plain session attributes, never a class of ours, as the pending login's ([mollu.archive.account.PendingIdentities]).
 * The member's number is kept because the framework empties the session's login before the
 * success handler runs ([MemberSessionContextRepository]): the handler puts that member back.
 */
data class LinkIntent(
    val provider: Provider,
    val memberId: Long,
    val expired: Boolean,
) {
    companion object {
        /** How long the provider's page may take (spec 8: 10 minutes). */
        val LIFETIME: Duration = Duration.ofMinutes(10)

        /** [Provider.code] (`String`). */
        const val PROVIDER = "mollu.link.provider"

        /** The member's number (`Long`). */
        const val MEMBER = "mollu.link.member"

        /** Epoch milliseconds (`Long`); the intent has expired from then on. */
        const val EXPIRES_AT = "mollu.link.expiresAt"

        private val ATTRIBUTES = listOf(PROVIDER, MEMBER, EXPIRES_AT)

        /** Records the intent in the session of [request], replacing an earlier one. */
        fun remember(
            request: HttpServletRequest,
            provider: Provider,
            memberId: Long,
            now: Instant,
        ) {
            val session = request.getSession(true)
            session.setAttribute(PROVIDER, provider.code)
            session.setAttribute(MEMBER, memberId)
            session.setAttribute(EXPIRES_AT, now.plus(LIFETIME).toEpochMilli())
        }

        /**
         * The intent of the session of [request], and gone from it: once used, even when it has
         * expired. Null when there is none (or a broken one, which is erased too).
         */
        fun take(
            request: HttpServletRequest,
            now: Instant,
        ): LinkIntent? {
            val session = request.getSession(false) ?: return null
            val provider = (session.getAttribute(PROVIDER) as? String)?.let(Provider::fromCode)
            val memberId = session.getAttribute(MEMBER) as? Long
            val expiresAt = session.getAttribute(EXPIRES_AT) as? Long
            val present = ATTRIBUTES.any { session.getAttribute(it) != null }
            clear(session)
            if (!present || provider == null || memberId == null || expiresAt == null) return null
            return LinkIntent(provider, memberId, expired = now.toEpochMilli() >= expiresAt)
        }

        fun clear(session: HttpSession) {
            ATTRIBUTES.forEach(session::removeAttribute)
        }
    }
}
