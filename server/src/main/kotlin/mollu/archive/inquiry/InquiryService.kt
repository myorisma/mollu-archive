package mollu.archive.inquiry

import com.fasterxml.jackson.annotation.JsonInclude
import mollu.archive.assets.AssetsProperties
import mollu.archive.jooq.tables.records.InquiriesRecord
import mollu.archive.jooq.tables.references.INQUIRIES
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.report.ReportReason
import mollu.archive.security.AuthClock
import mollu.archive.security.PasskeyOrigins
import mollu.archive.tactic.document.CodeValue
import org.jooq.DSLContext
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.ErrorResponseException
import java.net.URI
import java.time.Instant
import java.time.ZoneOffset

/** What an inquiry is about (spec 6.2 `inquiries`); the codes are an AI pick. */
enum class InquiryKind(
    override val code: String,
) : CodeValue {
    SUGGESTION("suggestion"),
    BUG("bug"),
    DATA_ERROR("data_error"),
    CONTENT_REPORT("content_report"),
    RIGHTS("rights"),
    PRIVACY("privacy"),
    OTHER("other"),
    ;

    companion object {
        fun fromCode(code: String?): InquiryKind? = entries.firstOrNull { it.code == code }
    }
}

/** 접수 or 처리 완료. */
enum class InquiryStatus(
    override val code: String,
) : CodeValue {
    RECEIVED("received"),
    HANDLED("handled"),
    ;

    companion object {
        fun fromCode(code: String?): InquiryStatus? = entries.firstOrNull { it.code == code }
    }
}

data class InquiryRequest(
    /** One of [InquiryKind]'s codes. */
    val kind: String? = null,
    /** At most 2000 characters after trimming; empty only for a `content_report` not `other`. */
    val body: String? = null,
    /** `http` or `https`, at most 500; for `content_report` required and on the service's own host. */
    val url: String? = null,
    /** `content_report` only, and required there: a report reason (spec 11.4). */
    val reportReason: String? = null,
    /** One address, at most 254; kept until 30 days after handling. */
    val replyEmail: String? = null,
    /** The path and query of the page the member came from, set by the screen, at most 500. */
    val fromPath: String? = null,
)

/** A refused field of `invalidInquiry`: [path] is a JSON Pointer into the request body. */
data class InquiryError(
    /** `missing`, `tooLong`, `invalid`, `notOwnSite` or `notAllowed`. */
    val reason: String,
    val path: String,
)

/** The member's own inquiry (`GET /me/inquiries`); the reply email is never sent back. */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class MyInquiry(
    val id: Long,
    val kind: InquiryKind,
    val body: String,
    val url: String? = null,
    val reportReason: ReportReason? = null,
    val createdAt: Instant,
    val status: InquiryStatus,
    val handledAt: Instant? = null,
)

data class MyInquiriesResponse(
    /** Newest first, at most [InquiryService.PAGE_SIZE]. */
    val items: List<MyInquiry>,
    /** Another page follows. */
    val hasMore: Boolean,
)

/** An inquiry on the admin's list, with its sender. */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class AdminInquiry(
    val id: Long,
    val kind: InquiryKind,
    val body: String,
    val url: String? = null,
    val reportReason: ReportReason? = null,
    val fromPath: String? = null,
    val replyEmail: String? = null,
    val memberId: Long,
    /** As stored: without the screen's " 선생님". */
    val displayName: String,
    val createdAt: Instant,
    val status: InquiryStatus,
    val handledAt: Instant? = null,
)

data class AdminInquiriesResponse(
    /** Newest first, at most [InquiryService.LIST_MAX]. */
    val items: List<AdminInquiry>,
)

data class InquirySummary(
    /** The 접수 inquiries, for the menu's badge. */
    val received: Int,
)

enum class InquiryProblem(
    val status: HttpStatus,
    val code: String,
    val detail: String,
) {
    INVALID_INQUIRY(HttpStatus.BAD_REQUEST, "invalidInquiry", "The inquiry breaks the rules; see errors."),
    ALREADY_REPORTED(
        HttpStatus.CONFLICT,
        "alreadyReported",
        "Your report of this address is still waiting for the admin.",
    ),
    INQUIRY_NOT_FOUND(HttpStatus.NOT_FOUND, "inquiryNotFound", "No such inquiry."),
    INVALID_FILTER(HttpStatus.BAD_REQUEST, "invalidFilter", "The status is not received or handled."),
}

/** Written by Spring MVC's problem+json handling, as [mollu.archive.account.AccountException]. */
class InquiryException(
    error: InquiryProblem,
    errors: List<InquiryError>? = null,
) : ErrorResponseException(
        error.status,
        ProblemDetail.forStatusAndDetail(error.status, error.detail).apply {
            setProperty("code", error.code)
            if (errors != null) setProperty("errors", errors)
        },
        null,
    )

/**
 * 제안/문의 (spec 6.2 `inquiries`, 8, 11.3, 11.4, Step 11k; design standard 66), in jOOQ. A member
 * sends one; only the sender and the admins read it; the admin marks it handled. A write-suspended
 * member may send (appeals come this way). The day limit is the rate limiter's; the retention is
 * [mollu.archive.admin.RecordRetention.purgeInquiries]. Web only, as the own origins are.
 */
@Service
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class InquiryService(
    private val dsl: DSLContext,
    private val clock: AuthClock,
    private val origins: PasskeyOrigins,
    private val assets: AssetsProperties,
) {
    @Transactional
    fun send(
        memberId: Long,
        request: InquiryRequest,
    ): MyInquiry {
        val errors = mutableListOf<InquiryError>()
        val kind = InquiryKind.fromCode(request.kind)
        if (kind == null) errors += InquiryError(if (request.kind == null) MISSING else INVALID, "/kind")
        val report = kind == InquiryKind.CONTENT_REPORT
        val reason = ReportReason.fromCode(request.reportReason)
        when {
            !report && request.reportReason != null -> errors += InquiryError(NOT_ALLOWED, "/reportReason")
            report && request.reportReason == null -> errors += InquiryError(MISSING, "/reportReason")
            report && reason == null -> errors += InquiryError(INVALID, "/reportReason")
        }
        val body = request.body?.trim().orEmpty()
        when {
            length(body) > BODY_MAX -> {
                errors += InquiryError(TOO_LONG, "/body")
            }

            body.isEmpty() && !(report && reason != null && reason != ReportReason.OTHER) -> {
                errors += InquiryError(MISSING, "/body")
            }
        }
        val url = request.url?.trim()?.takeIf { it.isNotEmpty() }
        when {
            url == null -> if (report) errors += InquiryError(MISSING, "/url")
            length(url) > URL_MAX || !isWebAddress(url) -> errors += InquiryError(INVALID, "/url")
            report && !isOwnAddress(url) -> errors += InquiryError(NOT_OWN_SITE, "/url")
        }
        val email = request.replyEmail?.trim()?.takeIf { it.isNotEmpty() }
        if (email != null && (length(email) > EMAIL_MAX || !EMAIL.matches(email))) {
            errors += InquiryError(INVALID, "/replyEmail")
        }
        val from = request.fromPath?.takeIf { it.isNotEmpty() }
        // A path on this site only: "//host" and "/\host" lead to another site in a browser.
        if (from != null &&
            (length(from) > URL_MAX || !from.startsWith("/") || from.startsWith("//") || '\\' in from)
        ) {
            errors += InquiryError(INVALID, "/fromPath")
        }
        if (errors.isNotEmpty()) throw InquiryException(InquiryProblem.INVALID_INQUIRY, errors)

        val row =
            dsl
                .insertInto(INQUIRIES)
                .set(INQUIRIES.USER_ID, memberId)
                .set(INQUIRIES.KIND, kind!!.code)
                .set(INQUIRIES.BODY, body)
                .set(INQUIRIES.URL, url)
                .set(INQUIRIES.REPORT_REASON, reason?.code)
                .set(INQUIRIES.FROM_PATH, from)
                .set(INQUIRIES.REPLY_EMAIL, email)
                .set(INQUIRIES.STATUS, InquiryStatus.RECEIVED.code)
                .set(INQUIRIES.CREATED_AT, clock.now().atOffset(ZoneOffset.UTC))
                .onConflictDoNothing()
                .returning()
                .fetchOne() ?: throw InquiryException(InquiryProblem.ALREADY_REPORTED)
        return mine(row)
    }

    /** `GET /me/inquiries?page=`: the member's own, newest first. */
    @Transactional(readOnly = true)
    fun mine(
        memberId: Long,
        page: Int,
    ): MyInquiriesResponse {
        val rows =
            dsl
                .selectFrom(INQUIRIES)
                .where(INQUIRIES.USER_ID.eq(memberId))
                .orderBy(INQUIRIES.CREATED_AT.desc(), INQUIRIES.ID.desc())
                .limit(PAGE_SIZE + 1)
                .offset(page.coerceIn(0, PAGE_MAX) * PAGE_SIZE)
                .fetch()
        return MyInquiriesResponse(rows.take(PAGE_SIZE).map(::mine), rows.size > PAGE_SIZE)
    }

    /** `GET /admin/inquiries?status=`: newest first, with the sender. */
    @Transactional(readOnly = true)
    fun list(statusCode: String): AdminInquiriesResponse {
        val status = InquiryStatus.fromCode(statusCode) ?: throw InquiryException(InquiryProblem.INVALID_FILTER)
        val items =
            dsl
                .select(INQUIRIES.asterisk(), USERS.DISPLAY_NAME)
                .from(INQUIRIES)
                .join(USERS)
                .on(USERS.ID.eq(INQUIRIES.USER_ID))
                .where(INQUIRIES.STATUS.eq(status.code))
                .orderBy(INQUIRIES.CREATED_AT.desc(), INQUIRIES.ID.desc())
                .limit(LIST_MAX)
                .fetch()
                .map { record ->
                    val row = record.into(INQUIRIES)
                    AdminInquiry(
                        id = row.id!!,
                        kind = InquiryKind.fromCode(row.kind)!!,
                        body = row.body!!,
                        url = row.url,
                        reportReason = ReportReason.fromCode(row.reportReason),
                        fromPath = row.fromPath,
                        replyEmail = row.replyEmail,
                        memberId = row.userId!!,
                        displayName = record.get(USERS.DISPLAY_NAME)!!,
                        createdAt = row.createdAt!!.toInstant(),
                        status = status,
                        handledAt = row.handledAt?.toInstant(),
                    )
                }
        return AdminInquiriesResponse(items)
    }

    @Transactional(readOnly = true)
    fun summary(): InquirySummary =
        InquirySummary(dsl.fetchCount(INQUIRIES, INQUIRIES.STATUS.eq(InquiryStatus.RECEIVED.code)))

    /** `POST /admin/inquiries/{id}/handle`: 처리 완료; asking again for a handled one changes nothing. */
    @Transactional
    fun handle(
        id: Long,
        adminId: Long,
    ) {
        val changed =
            dsl
                .update(INQUIRIES)
                .set(INQUIRIES.STATUS, InquiryStatus.HANDLED.code)
                .set(INQUIRIES.HANDLER_ID, adminId)
                .set(INQUIRIES.HANDLED_AT, clock.now().atOffset(ZoneOffset.UTC))
                .where(INQUIRIES.ID.eq(id).and(INQUIRIES.STATUS.eq(InquiryStatus.RECEIVED.code)))
                .execute()
        if (changed == 0 && !dsl.fetchExists(INQUIRIES, INQUIRIES.ID.eq(id))) {
            throw InquiryException(InquiryProblem.INQUIRY_NOT_FOUND)
        }
    }

    private fun mine(row: InquiriesRecord) =
        MyInquiry(
            id = row.id!!,
            kind = InquiryKind.fromCode(row.kind)!!,
            body = row.body!!,
            url = row.url,
            reportReason = ReportReason.fromCode(row.reportReason),
            createdAt = row.createdAt!!.toInstant(),
            status = InquiryStatus.fromCode(row.status)!!,
            handledAt = row.handledAt?.toInstant(),
        )

    private fun isWebAddress(url: String): Boolean =
        runCatching { URI(url) }.getOrNull()?.let {
            (it.scheme == "http" || it.scheme == "https") && !it.host.isNullOrEmpty()
        } == true

    /** On the service's own origin, or a card picture's address under the asset base. */
    private fun isOwnAddress(url: String): Boolean {
        val uri = URI(url)
        val origin = "${uri.scheme}://${uri.host}${if (uri.port == -1) "" else ":${uri.port}"}"
        return origin in origins.set ||
            (!assets.baseUrl.startsWith("/") && url.startsWith(assets.baseUrl.trimEnd('/') + "/"))
    }

    private fun length(text: String) = text.codePointCount(0, text.length)

    companion object {
        const val BODY_MAX = 2000
        const val URL_MAX = 500
        const val EMAIL_MAX = 254
        const val PAGE_SIZE = 20

        /** A page past any real list, so the offset cannot overflow. */
        private const val PAGE_MAX = 100_000
        const val LIST_MAX = 200

        private const val MISSING = "missing"
        private const val TOO_LONG = "tooLong"
        private const val INVALID = "invalid"
        private const val NOT_OWN_SITE = "notOwnSite"
        private const val NOT_ALLOWED = "notAllowed"

        /** One address: something, an @, a dotted domain; no spaces and no second address. */
        private val EMAIL = Regex("""[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+""")
    }
}
