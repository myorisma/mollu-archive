package mollu.archive.account

import mollu.archive.security.SecurityProblems
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.web.ErrorResponseException

/**
 * The account API's errors (plan step 5, section 6). Each is problem+json with a `code` the screen
 * switches on, the same shape the security filters write ([SecurityProblems]). The details are
 * fixed texts: no value from the request or the database goes into them.
 */
enum class AccountError(
    val status: HttpStatus,
    val code: String,
    val detail: String,
) {
    /** A member login whose member row is gone (for one, a development database emptied by hand). */
    NOT_A_MEMBER(HttpStatus.UNAUTHORIZED, SecurityProblems.UNAUTHENTICATED, "Not logged in."),
    NO_PENDING_IDENTITY(
        HttpStatus.UNAUTHORIZED,
        "noPendingIdentity",
        "No login waits for sign-up in this session, or it has expired.",
    ),
    TERMS_VERSION_CHANGED(HttpStatus.CONFLICT, "termsVersionChanged", "The terms have changed. Read them again."),
    AGE_NOT_CONFIRMED(
        HttpStatus.BAD_REQUEST,
        "ageNotConfirmed",
        "Sign-up needs the confirmation of being 14 or older.",
    ),
    INVALID_DISPLAY_NAME(HttpStatus.BAD_REQUEST, "invalidDisplayName", "The display name breaks the rules."),
    SIGNUP_CLOSED(HttpStatus.FORBIDDEN, "signupClosed", "Sign-up is closed."),
    ALREADY_REGISTERED(HttpStatus.CONFLICT, "alreadyRegistered", "This login belongs to a member already."),
    PASSKEY_NOT_FOUND(HttpStatus.NOT_FOUND, "passkeyNotFound", "The member has no such passkey."),
    INVALID_PASSKEY_LABEL(HttpStatus.BAD_REQUEST, "invalidPasskeyLabel", "The passkey name breaks the rules."),

    // The 명함's fields (spec 6.2, 8).
    INVALID_FRIEND_CODE(HttpStatus.BAD_REQUEST, "invalidFriendCode", "The friend code breaks the rules."),
    INVALID_MEMBER_CODE(HttpStatus.BAD_REQUEST, "invalidMemberCode", "The member code breaks the rules."),
    INVALID_NAMECARD_LINE(HttpStatus.BAD_REQUEST, "invalidNamecardLine", "The line breaks the rules."),
    STUDENT_NOT_FOUND(HttpStatus.BAD_REQUEST, "studentNotFound", "There is no such student."),

    // The game profiles (plan 2026-12-22 5.1).
    INVALID_INGAME_NICKNAME(HttpStatus.BAD_REQUEST, "invalidIngameNickname", "The in-game nickname breaks the rules."),

    /** An unknown `{server}` or `{field}` in a game profile address. */
    GAME_PROFILE_NOT_FOUND(HttpStatus.NOT_FOUND, "gameProfileNotFound", "There is no such game server or field."),

    /** Spec 3.2: the last of Google and Discord stays; passkeys do not count. */
    LAST_SOCIAL_ACCOUNT(HttpStatus.CONFLICT, "lastSocialAccount", "The last social login cannot be unlinked."),
    IDENTITY_NOT_FOUND(HttpStatus.NOT_FOUND, "identityNotFound", "The member has no login of this provider."),
    PROVIDER_ALREADY_LINKED(HttpStatus.CONFLICT, "providerAlreadyLinked", "The member has this provider already."),
    PROVIDER_OFF(HttpStatus.BAD_REQUEST, "providerOff", "This provider is not on."),

    /** Spec 3.1: the login the settings name as the admin's keeps the admin account the admin. */
    ADMIN_IDENTITY(HttpStatus.CONFLICT, "adminIdentity", "The login that makes the admin cannot be unlinked."),

    /** Spec 3.1 and 6.6: the admin's account stays. */
    ADMIN_CANNOT_WITHDRAW(HttpStatus.FORBIDDEN, "adminCannotWithdraw", "The admin account cannot leave."),

    /** `DELETE /signup/member` (spec 8): nothing in this session waits to agree to new terms. */
    NO_PENDING_RECONSENT(
        HttpStatus.NOT_FOUND,
        "noPendingReconsent",
        "No member waits in this session to agree to new terms.",
    ),

    // 쓰기 정지 and the settings, for the admin (spec 7, 11.4).
    MEMBER_NOT_FOUND(HttpStatus.NOT_FOUND, "memberNotFound", "There is no such member."),
    ADMIN_NOT_SUSPENDABLE(HttpStatus.BAD_REQUEST, "adminNotSuspendable", "The admin's writing cannot be suspended."),
    INVALID_SETTINGS(HttpStatus.BAD_REQUEST, "invalidSettings", "signupOpen is required."),
    INVALID_REASON(HttpStatus.BAD_REQUEST, "invalidReason", "The reason is empty or longer than 500 characters."),
}

/**
 * Spring MVC's problem+json handling writes it ([ErrorResponseException]), so there is no handler
 * of our own. In particular there is no catch-all `@ExceptionHandler`: method security's 403
 * must reach the security filters, not become a 500.
 */
class AccountException(
    val error: AccountError,
) : ErrorResponseException(
        error.status,
        ProblemDetail.forStatusAndDetail(error.status, error.detail).apply { setProperty("code", error.code) },
        null,
    )
