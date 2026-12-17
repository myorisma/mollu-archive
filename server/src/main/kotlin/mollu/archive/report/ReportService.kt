package mollu.archive.report

import com.fasterxml.jackson.annotation.JsonInclude
import mollu.archive.admin.ModerationLog
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.REPORTS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.picture.CardPictures
import mollu.archive.security.AuthClock
import mollu.archive.security.Viewer
import mollu.archive.tactic.TacticRules
import mollu.archive.tactic.TacticService
import mollu.archive.tactic.Visibility
import mollu.archive.tactic.document.CodeValue
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.ErrorResponseException
import java.time.Instant
import java.time.ZoneOffset

/** A report's reason (spec 11.4, user 2026-12-15); the codes are AI's. */
enum class ReportReason(
    override val code: String,
) : CodeValue {
    CONTENT("content"),
    PICTURE("picture"),
    RIGHTS("rights"),
    SPAM("spam"),
    OTHER("other"),
    ;

    companion object {
        fun fromCode(code: String?): ReportReason? = entries.firstOrNull { it.code == code }
    }
}

/** A report's state: waiting, handled by hiding the tactic, or dismissed (spec 6.2). */
enum class ReportStatus(
    override val code: String,
) : CodeValue {
    PENDING("pending"),
    HIDDEN("hidden"),
    REJECTED("rejected"),
    ;

    companion object {
        fun fromCode(code: String?): ReportStatus? = entries.firstOrNull { it.code == code }
    }
}

data class ReportRequest(
    /** `content`, `picture`, `rights`, `spam` or `other`. */
    val reason: String? = null,
    /** At most 500 characters after trimming; required for `other`. A blank note is none. */
    val note: String? = null,
)

data class AdminReportsResponse(
    /** The tactics with a pending report, for the "대기 n" segment (design 59.2). */
    val pendingTactics: Int,
    /** At most [ReportService.LIST_MAX], the latest first. */
    val tactics: List<AdminReportedTactic>,
)

@JsonInclude(JsonInclude.Include.NON_NULL)
data class AdminReportedTactic(
    val publicId: String,
    val title: String,
    val bossName: String,
    /** For "작성자 글쓰기 정지": `POST /admin/users/{authorId}/suspend`. */
    val authorId: Long,
    val authorName: String,
    val visibility: Visibility,
    val hiddenAt: Instant? = null,
    val hiddenReason: String? = null,
    /** The reports of the asked status, the latest first. The reporters are never named. */
    val reports: List<AdminReport>,
    /** The tactic's live card pictures, for "그림 지우기" from the report. */
    val pictures: List<CardPictures.LivePicture>,
)

@JsonInclude(JsonInclude.Include.NON_NULL)
data class AdminReport(
    val id: Long,
    val reason: ReportReason,
    val note: String? = null,
    val createdAt: Instant,
    val handledAt: Instant? = null,
)

enum class ReportError(
    val status: HttpStatus,
    val code: String,
    val detail: String,
) {
    INVALID_REPORT(
        HttpStatus.BAD_REQUEST,
        "invalidReport",
        "A report needs a known reason and a note of at most 500 characters, required for other.",
    ),
    ALREADY_REPORTED(HttpStatus.CONFLICT, "alreadyReported", "Your report on this tactic is still pending."),
    CANNOT_REPORT_OWN(HttpStatus.BAD_REQUEST, "cannotReportOwn", "An author does not report their own tactic."),
    TACTIC_NOT_FOUND(HttpStatus.NOT_FOUND, "tacticNotFound", "No such tactic."),
    REPORT_NOT_FOUND(HttpStatus.NOT_FOUND, "reportNotFound", "No such report."),
    PICTURE_NOT_FOUND(HttpStatus.NOT_FOUND, "pictureNotFound", "The reported tactic has no such live picture."),
    INVALID_FILTER(HttpStatus.BAD_REQUEST, "invalidFilter", "The status is not pending, hidden or rejected."),
}

/** Written by Spring MVC's problem+json handling, as [mollu.archive.account.AccountException]. */
class ReportException(
    val error: ReportError,
) : ErrorResponseException(
        error.status,
        ProblemDetail.forStatusAndDetail(error.status, error.detail).apply { setProperty("code", error.code) },
        null,
    )

/**
 * Reports and hiding (spec 6.2 `reports`, 11.4; design standard 59; gates plan P4), in jOOQ. The
 * tactic's hidden columns are not the JPA entity's to write ([mollu.archive.tactic.Tactic.hiddenAt]),
 * so hiding does not raise the revision. Each admin action that changes something writes one
 * `moderation_actions` row; asking again for the state a tactic is in changes and logs nothing.
 */
@Service
class ReportService(
    private val dsl: DSLContext,
    private val clock: AuthClock,
    private val log: ModerationLog,
    private val pictures: CardPictures,
) {
    /** `POST /tactics/{publicId}/reports`: on a tactic [viewer] may read, one pending per member. */
    @Transactional
    fun report(
        publicId: String,
        viewer: Viewer,
        body: ReportRequest,
    ) {
        val reason = ReportReason.fromCode(body.reason) ?: throw ReportException(ReportError.INVALID_REPORT)
        val note = body.note?.trim()?.takeIf { it.isNotEmpty() }
        if ((note != null && note.codePointCount(0, note.length) > NOTE_MAX) ||
            (reason == ReportReason.OTHER && note == null)
        ) {
            throw ReportException(ReportError.INVALID_REPORT)
        }
        val tacticId = readableId(publicId, viewer)
        val inserted =
            dsl
                .insertInto(REPORTS)
                .set(REPORTS.TACTIC_ID, tacticId)
                .set(REPORTS.REPORTER_ID, viewer.memberId)
                .set(REPORTS.REASON, reason.code)
                .set(REPORTS.NOTE, note)
                .set(REPORTS.STATUS, ReportStatus.PENDING.code)
                .set(REPORTS.CREATED_AT, now())
                .onConflictDoNothing()
                .execute()
        if (inserted == 0) throw ReportException(ReportError.ALREADY_REPORTED)
    }

    /** `GET /admin/reports?status=`: per tactic, the reports of that status (design 59.2). */
    @Transactional(readOnly = true)
    fun list(statusCode: String): AdminReportsResponse {
        val status = ReportStatus.fromCode(statusCode) ?: throw ReportException(ReportError.INVALID_FILTER)
        val pending =
            dsl
                .select(DSL.countDistinct(REPORTS.TACTIC_ID))
                .from(REPORTS)
                .where(REPORTS.STATUS.eq(ReportStatus.PENDING.code))
                .fetchSingle()
                .value1()
        // The 숨김 처리 tab is the tactics hidden now; the other two, those with reports of the status.
        val ids =
            if (status == ReportStatus.HIDDEN) {
                dsl
                    .select(TACTICS.ID)
                    .from(TACTICS)
                    .where(TACTICS.HIDDEN_AT.isNotNull)
                    .orderBy(TACTICS.HIDDEN_AT.desc(), TACTICS.ID.desc())
                    .limit(LIST_MAX)
                    .fetch(TACTICS.ID)
            } else {
                val latest = DSL.max(REPORTS.CREATED_AT)
                dsl
                    .select(REPORTS.TACTIC_ID, latest)
                    .from(REPORTS)
                    .where(REPORTS.STATUS.eq(status.code))
                    .groupBy(REPORTS.TACTIC_ID)
                    .orderBy(latest.desc(), REPORTS.TACTIC_ID.desc())
                    .limit(LIST_MAX)
                    .fetch(REPORTS.TACTIC_ID)
            }.map { it!! }
        if (ids.isEmpty()) return AdminReportsResponse(pending, emptyList())
        val reports =
            dsl
                .selectFrom(REPORTS)
                .where(REPORTS.TACTIC_ID.`in`(ids).and(REPORTS.STATUS.eq(status.code)))
                .orderBy(REPORTS.CREATED_AT.desc(), REPORTS.ID.desc())
                .fetch()
                .groupBy({ it.tacticId!! }) {
                    AdminReport(
                        id = it.id!!,
                        reason = ReportReason.fromCode(it.reason)!!,
                        note = it.note,
                        createdAt = it.createdAt!!.toInstant(),
                        handledAt = it.handledAt?.toInstant(),
                    )
                }
        val live = pictures.liveOf(ids)
        val rows =
            dsl
                .select(
                    TACTICS.ID,
                    TACTICS.PUBLIC_ID,
                    TACTICS.TITLE,
                    TACTICS.AUTHOR_ID,
                    TACTICS.VISIBILITY,
                    TACTICS.HIDDEN_AT,
                    TACTICS.HIDDEN_REASON,
                    BOSSES.NAME,
                    USERS.DISPLAY_NAME,
                ).from(TACTICS)
                .join(BOSSES)
                .on(BOSSES.KEY.eq(TACTICS.BOSS_KEY))
                .join(USERS)
                .on(USERS.ID.eq(TACTICS.AUTHOR_ID))
                .where(TACTICS.ID.`in`(ids))
                .fetch()
                .associateBy { it.get(TACTICS.ID)!! }
        val tactics =
            ids.mapNotNull { id ->
                rows[id]?.let { row ->
                    AdminReportedTactic(
                        publicId = row.get(TACTICS.PUBLIC_ID)!!,
                        title = row.get(TACTICS.TITLE)!!,
                        bossName = row.get(BOSSES.NAME)!!,
                        authorId = row.get(TACTICS.AUTHOR_ID)!!,
                        authorName = row.get(USERS.DISPLAY_NAME)!!,
                        visibility = Visibility.fromCode(row.get(TACTICS.VISIBILITY)!!)!!,
                        hiddenAt = row.get(TACTICS.HIDDEN_AT)?.toInstant(),
                        hiddenReason = row.get(TACTICS.HIDDEN_REASON),
                        reports = reports[id].orEmpty(),
                        pictures = live[id].orEmpty(),
                    )
                }
            }
        return AdminReportsResponse(pending, tactics)
    }

    /** `POST /admin/reports/{id}/dismiss`: every pending report of that report's tactic. */
    @Transactional
    fun dismiss(
        reportId: Long,
        adminId: Long,
    ) {
        val tacticId = tacticOfReport(reportId)
        val tactic = lockTactic(TACTICS.ID.eq(tacticId))!!
        val handled = handlePending(tacticId, ReportStatus.REJECTED, adminId)
        if (handled > 0) log.tactic(adminId, tacticId, tactic.text, ModerationLog.DISMISS_REPORT, "reports $handled")
    }

    /**
     * `POST /admin/tactics/{publicId}/hide`: hidden with [reason]; its pending reports handled. Only
     * a shared or public tactic: the admin does not read a private one (terms), so it is not found.
     */
    @Transactional
    fun hide(
        publicId: String,
        adminId: Long,
        reason: String,
    ) {
        val shared = TACTICS.PUBLIC_ID.eq(publicId).and(TACTICS.VISIBILITY.ne(Visibility.PRIVATE.code))
        val tactic = lockTactic(shared) ?: throw ReportException(ReportError.TACTIC_NOT_FOUND)
        if (tactic.hidden) return
        dsl
            .update(TACTICS)
            .set(TACTICS.HIDDEN_AT, now())
            .set(TACTICS.HIDDEN_REASON, reason)
            .where(TACTICS.ID.eq(tactic.id))
            .execute()
        handlePending(tactic.id, ReportStatus.HIDDEN, adminId)
        log.tactic(adminId, tactic.id, tactic.text, ModerationLog.HIDE_TACTIC, reason)
    }

    /** `POST /admin/tactics/{publicId}/unhide`: shown again; the reason goes (privacy policy). */
    @Transactional
    fun unhide(
        publicId: String,
        adminId: Long,
    ) {
        val tactic = lockTactic(TACTICS.PUBLIC_ID.eq(publicId)) ?: throw ReportException(ReportError.TACTIC_NOT_FOUND)
        if (!tactic.hidden) return
        dsl
            .update(TACTICS)
            .setNull(TACTICS.HIDDEN_AT)
            .setNull(TACTICS.HIDDEN_REASON)
            .where(TACTICS.ID.eq(tactic.id))
            .execute()
        log.tactic(adminId, tactic.id, tactic.text, ModerationLog.UNHIDE_TACTIC, "")
    }

    /**
     * `POST /admin/reports/{id}/card-pictures/{pictureId}/remove`: a live picture of the reported
     * tactic, removed with its family as 그림 지우기 does, [reason] logged with the count.
     */
    @Transactional
    fun removePicture(
        reportId: Long,
        pictureId: String,
        adminId: Long,
        reason: String,
    ): Int {
        val tacticId = tacticOfReport(reportId)
        if (!pictures.isLiveIn(pictureId, tacticId)) throw ReportException(ReportError.PICTURE_NOT_FOUND)
        return pictures.removeFamily(pictureId, adminId, reason) ?: throw ReportException(ReportError.PICTURE_NOT_FOUND)
    }

    private class LockedTactic(
        val id: Long,
        val text: String,
        val hidden: Boolean,
    )

    /** The tactic row `for no key update`, as a save takes it, so a hide and a save go one by one. */
    private fun lockTactic(condition: org.jooq.Condition): LockedTactic? =
        dsl
            .select(TACTICS.ID, TACTICS.PUBLIC_ID, TACTICS.TITLE, TACTICS.HIDDEN_AT)
            .from(TACTICS)
            .where(condition)
            .forNoKeyUpdate()
            .fetchOne()
            ?.let { LockedTactic(it.value1()!!, "${it.value2()} ${it.value3()}", it.value4() != null) }

    private fun tacticOfReport(reportId: Long): Long =
        dsl.fetchValue(REPORTS.TACTIC_ID, REPORTS.ID.eq(reportId))
            ?: throw ReportException(ReportError.REPORT_NOT_FOUND)

    private fun handlePending(
        tacticId: Long,
        status: ReportStatus,
        adminId: Long,
    ): Int =
        dsl
            .update(REPORTS)
            .set(REPORTS.STATUS, status.code)
            .set(REPORTS.HANDLER_ID, adminId)
            .set(REPORTS.HANDLED_AT, now())
            .where(REPORTS.TACTIC_ID.eq(tacticId).and(REPORTS.STATUS.eq(ReportStatus.PENDING.code)))
            .execute()

    /**
     * The row id of a tactic [viewer] may read and did not write, locked `for key share` as a like
     * does; not found, or 400 `cannotReportOwn` for the author.
     */
    private fun readableId(
        publicId: String,
        viewer: Viewer,
    ): Long {
        if (!TacticService.isPublicId(publicId)) throw ReportException(ReportError.TACTIC_NOT_FOUND)
        val row =
            dsl
                .select(TACTICS.ID, TACTICS.AUTHOR_ID)
                .from(TACTICS)
                .where(TACTICS.PUBLIC_ID.eq(publicId).and(TacticRules.readableBy(viewer)))
                .forKeyShare()
                .fetchOne() ?: throw ReportException(ReportError.TACTIC_NOT_FOUND)
        if (row.value2() == viewer.memberId) throw ReportException(ReportError.CANNOT_REPORT_OWN)
        return row.value1()!!
    }

    private fun now() = clock.now().atOffset(ZoneOffset.UTC)

    companion object {
        /** The longest note, in code points (user 2026-12-15). */
        const val NOTE_MAX = 500

        /** The most tactics one list answers; more wait until the first are handled. */
        const val LIST_MAX = 200
    }
}
