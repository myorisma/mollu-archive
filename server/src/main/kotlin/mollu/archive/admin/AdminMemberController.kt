package mollu.archive.admin

import io.swagger.v3.oas.annotations.media.ArraySchema
import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.account.Role
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.security.AuthClock
import mollu.archive.security.CurrentMember
import mollu.archive.security.SecurityConfig
import org.jooq.DSLContext
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import java.time.ZoneOffset
import kotlin.random.Random

data class SuspensionRequest(
    /** Why, for the moderation log: 1-500 characters after trimming. */
    val reason: String? = null,
)

data class SuspendedMemberResponse(
    val id: Long,
    /** As stored: without the screen's " 선생님". */
    val displayName: String,
    val suspendedAt: Instant,
    /** The latest suspension's reason from the moderation log; null when none is logged. */
    val reason: String?,
)

/** The member's new display name after 닉네임 초기화 (spec 11.4). */
data class DisplayNameResetDoneResponse(
    val id: Long,
    /** "블평" and four digits, as stored. */
    val displayName: String,
)

/**
 * 쓰기 정지 for the admin (spec 7 `/admin/users/{id}/suspend`, `/unsuspend`, 11.4; gates plan P3).
 * The member is found from a report row (Step 14's reports) and lifted from the list on
 * `/admin/settings`; there is no member search (main's pick, 2026-12-15). Each change is one
 * `moderation_actions` row; asking again for the state a member is in changes and logs nothing.
 * What the suspension refuses: [mollu.archive.security.WriteSuspensionFilter].
 */
@RestController
@RequestMapping("/api/v1/admin/users")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminMemberController(
    private val dsl: DSLContext,
    private val current: CurrentMember,
    private val clock: AuthClock,
    private val log: ModerationLog,
) {
    @GetMapping("/suspended")
    @ApiResponse(
        responseCode = "200",
        description = "The suspended members, the latest suspension first.",
        content = [Content(array = ArraySchema(schema = Schema(implementation = SuspendedMemberResponse::class)))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`. Not the admin.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional(readOnly = true)
    fun suspendedMembers(): List<SuspendedMemberResponse> {
        val rows =
            dsl
                .select(USERS.ID, USERS.DISPLAY_NAME, USERS.WRITE_SUSPENDED_AT)
                .from(USERS)
                .where(USERS.WRITE_SUSPENDED_AT.isNotNull)
                .orderBy(USERS.WRITE_SUSPENDED_AT.desc(), USERS.ID.desc())
                .fetch()
        val reasons = log.suspensionReasons(rows.map { it.value1()!! })
        return rows.map {
            val id = it.value1()!!
            SuspendedMemberResponse(id, it.value2()!!, it.value3()!!.toInstant(), reasons[id])
        }
    }

    @PostMapping("/{id}/suspend")
    @ApiResponse(
        responseCode = "200",
        description = "Suspended, now or already (then the first time stays and nothing is logged).",
        content = [Content(schema = Schema(implementation = SuspendedMemberResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidReason` or `adminNotSuspendable`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` or `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `memberNotFound`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun suspend(
        @PathVariable id: Long,
        @RequestBody body: SuspensionRequest,
    ): SuspendedMemberResponse {
        val reason = reasonOf(body)
        val name = memberName(id)
        val now = clock.now().atOffset(ZoneOffset.UTC)
        val changed =
            dsl
                .update(USERS)
                .set(USERS.WRITE_SUSPENDED_AT, now)
                .where(USERS.ID.eq(id).and(USERS.WRITE_SUSPENDED_AT.isNull))
                .execute()
        if (changed == 1) log.member(adminId(), id, name, ModerationLog.SUSPEND_WRITING, reason)
        val at = dsl.fetchValue(USERS.WRITE_SUSPENDED_AT, USERS.ID.eq(id))!!
        return SuspendedMemberResponse(id, name, at.toInstant(), log.suspensionReason(id))
    }

    @PostMapping("/{id}/unsuspend")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "Writing is open again, now or already (then nothing is logged).")
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidReason`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` or `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `memberNotFound`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun unsuspend(
        @PathVariable id: Long,
        @RequestBody body: SuspensionRequest,
    ) {
        val reason = reasonOf(body)
        val name = memberName(id)
        val changed =
            dsl
                .update(USERS)
                .setNull(USERS.WRITE_SUSPENDED_AT)
                .where(USERS.ID.eq(id).and(USERS.WRITE_SUSPENDED_AT.isNotNull))
                .execute()
        if (changed == 1) log.member(adminId(), id, name, ModerationLog.UNSUSPEND_WRITING, reason)
    }

    /**
     * 닉네임 초기화 (spec 8, 11.4): "블평" and four random digits, a `resetDisplayName` row naming
     * the old name, and the member's notice. Names are not unique, so a drawn name is never retried.
     * Each press is a new reset, logged; the admin is refused as for a suspension.
     */
    @PostMapping("/{id}/reset-display-name")
    @ApiResponse(
        responseCode = "200",
        description = "The new display name.",
        content = [Content(schema = Schema(implementation = DisplayNameResetDoneResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidReason` or `adminNotSuspendable` (the admin's own name stays).",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` or `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `memberNotFound`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun resetDisplayName(
        @PathVariable id: Long,
        @RequestBody body: SuspensionRequest,
    ): DisplayNameResetDoneResponse {
        val reason = reasonOf(body)
        val old = memberName(id)
        val name = DEFAULT_NAME + "%04d".format(Random.nextInt(10_000))
        dsl
            .update(USERS)
            .set(USERS.DISPLAY_NAME, name)
            .set(USERS.DISPLAY_NAME_RESET_AT, clock.now().atOffset(ZoneOffset.UTC))
            .where(USERS.ID.eq(id))
            .execute()
        log.member(adminId(), id, old, ModerationLog.RESET_DISPLAY_NAME, reason)
        return DisplayNameResetDoneResponse(id, name)
    }

    /** The member's display name; the admin is never suspended (the filter would not hold them either). */
    private fun memberName(id: Long): String {
        val row =
            dsl
                .select(USERS.DISPLAY_NAME, USERS.ROLE)
                .from(USERS)
                .where(USERS.ID.eq(id))
                .fetchOne()
                ?: throw AccountException(AccountError.MEMBER_NOT_FOUND)
        if (row.value2() == Role.ADMIN.code) throw AccountException(AccountError.ADMIN_NOT_SUSPENDABLE)
        return row.value1()!!
    }

    private fun adminId(): Long = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)

    companion object {
        private const val PROBLEM = MediaType.APPLICATION_PROBLEM_JSON_VALUE

        /** The longest reason, in code points. */
        const val REASON_MAX = 500

        /** The reset name's word, before four digits (user Q7, 2026-12-22: "블평xxxx"). */
        const val DEFAULT_NAME = "블평"

        fun reasonOf(body: SuspensionRequest): String {
            val reason = body.reason?.trim().orEmpty()
            if (reason.isEmpty() || reason.codePointCount(0, reason.length) > REASON_MAX) {
                throw AccountException(AccountError.INVALID_REASON)
            }
            return reason
        }
    }
}
