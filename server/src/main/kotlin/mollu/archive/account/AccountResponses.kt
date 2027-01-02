package mollu.archive.account

import com.fasterxml.jackson.annotation.JsonInclude
import io.swagger.v3.oas.annotations.media.Schema
import java.time.Instant
import java.util.Optional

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

/**
 * `PATCH /me` (spec 8): a field left out is unchanged. The 명함 fields are owner-only (spec 6.2).
 */
data class UpdateMeRequest(
    /** The rule is in spec 6.2, the same as at sign-up. */
    val displayName: String? = null,
    /** The 당번 학생's ID; `null` clears it (left out: unchanged). */
    @field:Schema(types = ["integer", "null"], format = "int32")
    val dutyStudentId: Optional<Int>? = null,
    /** Exactly 13 upper-case letters and digits (spaces dropped, case folded); `""` clears it. */
    val memberCode: String? = null,
    val namecardBackground: NamecardBackground? = null,
    val namecardLineMode: NamecardLineMode? = null,
    /** The member's own line: 1 to 40 characters, the display name's character rules; `""` clears it. */
    val namecardLine: String? = null,
)

/**
 * `PUT /me/game-profiles/{server}` (plan 5.1): a field left out is unchanged; `""` clears a text
 * field. `DELETE /me/game-profiles/{server}/{field}` empties a text field, also under 쓰기 정지.
 */
data class GameProfileRequest(
    /** Exactly 8 upper-case letters (spaces dropped, case folded), for both servers for now. */
    val friendCode: String? = null,
    /** 1 to 20 characters, trimmed, one line, no invisible character. */
    val ingameNickname: String? = null,
    /** 자동 수락 (true) or 직접 확인 (false); once said it changes, never back to "not said". */
    val autoAccept: Boolean? = null,
)

/** One server's game profile, the member's own. Empty fields are left out. */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class GameProfileResponse(
    val server: GameServer,
    val friendCode: String? = null,
    val ingameNickname: String? = null,
    val autoAccept: Boolean? = null,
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
    /**
     * The 명함 (spec 6.2), from here on: the member's own, in no other response. Left out when
     * empty. The 당번 학생 is left out when none was picked or the student is gone.
     */
    val dutyStudentId: Int? = null,
    /** Private: never shown to anyone but the member. */
    val memberCode: String? = null,
    val namecardBackground: NamecardBackground,
    val namecardLineMode: NamecardLineMode,
    /** The member's own line, whatever the mode. */
    val namecardLine: String? = null,
    /**
     * The 당번 학생's recruit line (spec 11.1), for the 명함 꾸미기 dialog. Left out with no 당번, for a
     * student without one (Japan-only students) and while the lines are taken down.
     */
    val officialLine: String? = null,
    /**
     * The 대표 대사 the card shows (spec 6.2): with `official` the recruit line, or the member's
     * own line when there is none; with `custom` the own line; with `hidden` none. Left out: no line.
     */
    val cardLine: String? = null,
    /** 프로필 공개 (plan 5.1): off until the member turns it on. */
    val profilePublic: Boolean,
    /** The member's game profiles, Korea first; a server with nothing saved is not listed. */
    val gameProfiles: List<GameProfileResponse>,
    /**
     * 쓰기 정지 (spec 11.4): the writes others see are refused with `writeSuspended` until lifted.
     * Left out while the member may write.
     */
    val writeSuspension: WriteSuspensionResponse? = null,
    /**
     * 닉네임 초기화 (spec 11.4): the admin reset the display name and the member has not closed the
     * notice or renamed since. Left out otherwise.
     */
    val displayNameReset: DisplayNameResetResponse? = null,
)

/** When and why the admin reset the member's display name, for the member's one-time notice. */
data class DisplayNameResetResponse(
    val at: Instant,
    /** The reason of the latest `resetDisplayName` row, verbatim; null when none is logged. */
    val reason: String?,
)

/** Since when the member's writing is suspended, and why (legal G2b), for the member's notice. */
data class WriteSuspensionResponse(
    val since: Instant,
    /** The reason of the latest suspension in the moderation log; null when none is logged. */
    val reason: String?,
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

/** `PATCH /me/passkeys/{id}`: the passkey's new name, under the registration's rule (spec 8). */
data class PasskeyRenameRequest(
    val label: String,
)

/** Where the screen sends the browser to link a social account (`POST /me/identities/{provider}/link`). */
data class LinkStartResponse(
    /** The provider's start address with `?return=/me`, opened in the same tab. */
    val location: String,
)
