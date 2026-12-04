package mollu.archive.account

import com.fasterxml.jackson.annotation.JsonInclude
import java.time.Instant

// Request and response types of the account API (plan step 5, section 6). Neither a member's
// number nor a provider's subject is in any of them.

data class SignupStatusResponse(
    val signupOpen: Boolean,
    /** The terms version to agree to; `POST /signup` sends it back. */
    val termsVersion: Int,
    /** The login waiting in this session for sign-up or agreeing again; null when there is none. */
    val pending: PendingIdentityResponse?,
    /**
     * The social sign-ins this server offers now, in the order of the popup's buttons. A provider
     * whose client is not set (Discord until its app exists) is left out; its start address only
     * comes back with `?login=error`. Passkey sign-in is always offered.
     */
    val providers: List<Provider>,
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

@JsonInclude(JsonInclude.Include.NON_NULL)
data class MeResponse(
    /** As stored: without the screen's " 선생님". */
    val displayName: String,
    val role: Role,
    val joinedAt: Instant,
    /** The logins linked to the account, oldest first, by provider only. */
    val identities: List<IdentityResponse>,
    /**
     * For the admin only: which linked provider designates the admin (spec 3.1, 8). That login
     * cannot be unlinked. Left out for a member; the subject is never in it.
     */
    val adminProvider: Provider? = null,
)

data class IdentityResponse(
    val provider: Provider,
)

/** One of the member's passkeys (`GET /me/passkeys`). */
data class PasskeyResponse(
    /** The credential id, Base64URL: the `{id}` of `DELETE /me/passkeys/{id}`. */
    val id: String,
    /** The name the member gave it when registering. */
    val label: String,
    val createdAt: Instant?,
    /** Null until it is first used to sign in. */
    val lastUsedAt: Instant?,
)

/** Where the screen sends the browser to link a social account (`POST /me/identities/{provider}/link`). */
data class LinkStartResponse(
    /** The provider's start address with `?return=/me`, opened in the same tab. */
    val location: String,
)
