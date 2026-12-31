package mollu.archive.tactic

import com.fasterxml.jackson.annotation.JsonInclude
import mollu.archive.tactic.document.CodeValue
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity

/**
 * Why a tactic or a draft was refused, or what a warning is about (plan step 6, section 7; the
 * spec 6.5 rule each one belongs to is noted).
 */
enum class TacticReason(
    override val code: String,
) : CodeValue {
    // 6.5-1
    UNKNOWN_KIND("unknownKind"),
    UNSUPPORTED_SCHEMA_VERSION("unsupportedSchemaVersion"),

    // 6.5-2
    UNKNOWN_STUDENT("unknownStudent"),
    UNKNOWN_GIMMICK("unknownGimmick"),
    GIMMICK_OF_OTHER_BOSS("gimmickOfOtherBoss"),

    /** A gimmick block's target on a gimmick without the student target flag, or not a student. */
    GIMMICK_TARGET_NOT_ALLOWED("gimmickTargetNotAllowed"),

    /** A gimmick block's student target that is not a member of the block's party. */
    GIMMICK_TARGET_NOT_MEMBER("gimmickTargetNotMember"),

    /** An `ex` block's `exTagId` that is no tag of the block's student (no such tag at all, too). */
    UNKNOWN_EX_TAG("unknownExTag"),

    /**
     * An `ex` block's `secondTarget` without a tag of `target_count` 2, or with a `target` or
     * `secondTarget` that is not a student (spec 6.3 "Second target of an EX block").
     */
    SECOND_TARGET_NOT_ALLOWED("secondTargetNotAllowed"),

    /** An `ex` block whose `target` and `secondTarget` name the same student, or its two forms. */
    SECOND_TARGET_SAME("secondTargetSame"),

    // 6.5-3
    START_SKILL_NOT_MEMBER("startSkillNotMember"),

    // The composition rules of 6.5, refused since step 8 (plan step 8, section 3.5).
    MULTIPLE_ASSISTS("multipleAssists"),
    STUDENT_TWICE_IN_PARTY("studentTwiceInParty"),
    STUDENT_IN_TWO_PARTIES("studentInTwoParties"),
    TOO_MANY_START_SKILLS("tooManyStartSkills"),
    DUPLICATE_START_SKILL("duplicateStartSkill"),

    // 6.5-4
    UNKNOWN_BOSS("unknownBoss"),
    CONTENT_NOT_FOR_BOSS("contentNotForBoss"),
    TERRAIN_NOT_FOR_BOSS("terrainNotForBoss"),
    ARMOR_TYPE_NOT_BOSS_ARMOR("armorTypeNotBossArmor"),

    // 6.5-5
    DIFFICULTY_TOO_HIGH("difficultyTooHigh"),
    BOSS_NOT_RELEASED("bossNotReleased"),

    // 6.5-6
    UNKNOWN_SEASON("unknownSeason"),
    SEASON_MISMATCH("seasonMismatch"),
    SEASON_NOT_REPRESENTATIVE("seasonNotRepresentative"),

    // 6.5-8
    TOO_LARGE("tooLarge"),
    TOO_LONG("tooLong"),
    TOO_MANY("tooMany"),
    INVALID_VIDEO_URL("invalidVideoUrl"),
    INVALID_TEXT("invalidText"),
    NUMBER_OUT_OF_RANGE("numberOutOfRange"),

    /** A `uniqueItemTier` for a student without a unique item (spec 6.5-2). */
    NO_UNIQUE_ITEM("noUniqueItem"),

    /** A party with a student and without both `startHp` values (Q17, 2026-12-08). */
    START_HP_REQUIRED("startHpRequired"),

    // 6.5-9
    INVALID_ID("invalidId"),
    DUPLICATE_ID("duplicateId"),

    // 6.5-14 (Step 14b): at `…/steps/N/picture/id`, so the path names the card.

    /** No such picture, one of another tactic, or not of the ID's form. */
    UNKNOWN_PICTURE("unknownPicture"),

    /** The same picture on a second card. */
    DUPLICATE_PICTURE("duplicatePicture"),

    /** The picture would pass the tactic's or the member's quota (spec 6.5 limits). */
    PICTURE_QUOTA("pictureQuota"),

    // 6.5-10
    UNKNOWN_PROPERTY("unknownProperty"),

    // 6.5-11, and an unknown slot or unit code (6.5-12)
    INVALID_VALUE("invalidValue"),
    DUPLICATE_PROPERTY("duplicateProperty"),

    // 6.5-12
    DUPLICATE_SLOT("duplicateSlot"),
    INVALID_TIME_REMAINING("invalidTimeRemaining"),

    // A shared tactic keeps a title and a party with a student (6.5).
    PUBLISH_CONDITION_UNMET("publishConditionUnmet"),

    // An empty body, a syntax error, a body that does not end.
    MALFORMED_JSON("malformedJson"),
}

/**
 * One refusal or warning. [path] is a JSON Pointer from the root of the request body (spec 6.5),
 * for one `/tactic/document/parties/0/members/1/studentId`; "" is the body as a whole.
 */
data class TacticError(
    val reason: TacticReason,
    val path: String,
)

/** The `code` of a tactic API error, with its status and its fixed detail. */
enum class TacticProblemCode(
    val status: HttpStatus,
    val code: String,
    val detail: String,
) {
    TACTIC_REJECTED(HttpStatus.BAD_REQUEST, "tacticRejected", "The tactic breaks the rules."),
    DRAFT_REJECTED(HttpStatus.BAD_REQUEST, "draftRejected", "The draft breaks the rules."),
    TACTIC_NOT_FOUND(HttpStatus.NOT_FOUND, "tacticNotFound", "No such tactic."),
    INVALID_PAGE(HttpStatus.BAD_REQUEST, "invalidPage", "The page is not a whole number of at least 1."),
    INVALID_FILTER(HttpStatus.BAD_REQUEST, "invalidFilter", "A filter or the sort is not valid."),
    NOT_AUTHOR(HttpStatus.FORBIDDEN, "notAuthor", "Only the author can change this tactic."),

    /** The fork of a hidden tactic that the viewer may still read: its author or an admin. */
    TACTIC_HIDDEN(HttpStatus.FORBIDDEN, "tacticHidden", "A hidden tactic cannot be forked."),
    REVISION_CONFLICT(
        HttpStatus.CONFLICT,
        "revisionConflict",
        "The tactic has changed since it was read. Read it again.",
    ),

    // The card picture upload (Step 14b, card pictures plan 4).
    PICTURE_TOO_LARGE(HttpStatus.CONTENT_TOO_LARGE, "pictureTooLarge", "The picture is over 8 MiB."),
    PICTURE_PIXELS(HttpStatus.BAD_REQUEST, "picturePixels", "The picture is over 8,388,608 pixels."),
    PICTURE_FORMAT(HttpStatus.BAD_REQUEST, "pictureFormat", "The picture is not a readable JPEG, PNG or WebP."),

    /**
     * Too many pending pictures (spec 6.5 limits): the tactic has 5 that its document or stored draft
     * names, or the member has 200 pending pictures or 50 MiB of them over all tactics. A save attaches
     * only the pictures its document names; the daily cleanup removes the rest a day or more after
     * their upload.
     */
    PICTURE_QUOTA(HttpStatus.TOO_MANY_REQUESTS, "pictureQuota", "Too many unsaved pictures."),

    /** The member has tried the most uploads of one hour, refused ones included (spec 6.5 limits). */
    PICTURE_HOURLY(HttpStatus.TOO_MANY_REQUESTS, "pictureHourly", "Too many pictures uploaded in the last hour."),

    /** One picture is decoded at a time; `Retry-After` says when to try again. */
    PICTURE_BUSY(HttpStatus.SERVICE_UNAVAILABLE, "pictureBusy", "The server is busy with other pictures."),
}

/**
 * The tactic API's error body, written as application/problem+json by Boot's mapper (so it does
 * not implement [TacticJsonBody]). It has the members of the other errors (`detail`, `status`,
 * `title` and `code`, as the security filters and the account API write them; no `type`, which
 * then means about:blank, and no `instance`) and adds [errors] and [currentRevision]. The detail
 * is fixed per code: no value from the request or the database goes into it.
 *
 * A type of its own rather than properties on Spring's ProblemDetail, so that OpenAPI describes
 * [errors] and the screen gets its type. Empty members are left out, as ProblemDetail does.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class TacticProblem(
    /** The reason phrase of the status. */
    val title: String,
    val status: Int,
    val detail: String,
    val code: String,
    /** 400 only. */
    val errors: List<TacticError>?,
    /** 409, when the current revision is known. */
    val currentRevision: Long?,
) {
    companion object {
        fun of(
            code: TacticProblemCode,
            errors: List<TacticError>? = null,
            currentRevision: Long? = null,
        ): TacticProblem =
            TacticProblem(
                title = code.status.reasonPhrase,
                status = code.status.value(),
                detail = code.detail,
                code = code.code,
                errors = errors,
                currentRevision = currentRevision,
            )
    }
}

/** The problem+json answer of [error], for the tactic controllers' exception handlers. */
internal fun tacticProblemResponse(error: TacticException): ResponseEntity<TacticProblem> =
    tacticProblemResponse(TacticProblem.of(error.code, error.errors, error.currentRevision))

/** [body] as a problem+json answer with its status. */
internal fun tacticProblemResponse(body: TacticProblem): ResponseEntity<TacticProblem> =
    ResponseEntity
        .status(body.status)
        .contentType(MediaType.APPLICATION_PROBLEM_JSON)
        .body(body)
