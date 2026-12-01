package mollu.archive.account

import java.time.Instant

// Request and response types of the account API (plan step 5, section 6). Neither a member's
// number nor a provider's subject is in any of them.

data class SignupStatusResponse(
    val signupOpen: Boolean,
    /** The terms version to agree to; `POST /signup` sends it back. */
    val termsVersion: Int,
    /** The login waiting in this session for sign-up or agreeing again; null when there is none. */
    val pending: PendingIdentityResponse?,
)

data class PendingIdentityResponse(
    val provider: Provider,
    val reason: PendingReason,
)

data class SignUpRequest(
    /** The terms version the person read and agreed to. It must be the current one. */
    val termsVersion: Int,
    /** "I am 14 or older". Sign-up only; agreeing to new terms does not ask again. */
    val ageConfirmed: Boolean? = null,
    /** Sign-up only. The rule is in spec 6.2. */
    val displayName: String? = null,
)

data class UpdateMeRequest(
    /** The rule is in spec 6.2, the same as at sign-up. */
    val displayName: String,
)

data class MeResponse(
    /** As stored: without the screen's " 선생님". */
    val displayName: String,
    val role: Role,
    val joinedAt: Instant,
    /** The logins linked to the account, oldest first, by provider only. */
    val identities: List<IdentityResponse>,
)

data class IdentityResponse(
    val provider: Provider,
)
