package mollu.archive.inquiry

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.security.CurrentMember
import mollu.archive.security.SecurityConfig
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

private const val PROBLEM = MediaType.APPLICATION_PROBLEM_JSON_VALUE

/** A member's 제안/문의 (spec 8 `POST /inquiries`, `GET /me/inquiries`; design standard 66). */
@RestController
@RequestMapping("/api/v1")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class InquiryController(
    private val inquiries: InquiryService,
    private val current: CurrentMember,
) {
    @PostMapping("/inquiries")
    @ResponseStatus(HttpStatus.CREATED)
    @ApiResponse(
        responseCode = "201",
        description = "Sent; the stored item. A write-suspended member may send too.",
        content = [Content(schema = Schema(implementation = MyInquiry::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidInquiry`, with `errors` (`{ reason, path }`: `missing`, `tooLong`, `invalid`, " +
                "`notOwnSite` or `notAllowed` at `/kind`, `/body`, `/url`, `/reportReason`, `/replyEmail`, `/fromPath`).",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "409",
        description = "`code`: `alreadyReported`: the member's content report of the address is still 접수.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "429",
        description = "`code`: `tooManyRequests`: 10 a day, or the writes per minute; `Retry-After` says.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun send(
        @RequestBody body: InquiryRequest,
    ): MyInquiry = inquiries.send(memberId(), body)

    @GetMapping("/me/inquiries")
    @ApiResponse(
        responseCode = "200",
        description = "The member's inquiries, newest first, 20 a page.",
        content = [Content(schema = Schema(implementation = MyInquiriesResponse::class))],
    )
    fun mine(
        @RequestParam(defaultValue = "0") page: Int,
    ): MyInquiriesResponse = inquiries.mine(memberId(), page)

    private fun memberId(): Long = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)
}

/** The admin's 문의 (spec 8 `/admin/inquiries`; design standard 66.6). Admins only, with CSRF. */
@RestController
@RequestMapping("/api/v1/admin/inquiries")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminInquiryController(
    private val inquiries: InquiryService,
    private val current: CurrentMember,
) {
    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "The inquiries of the status, newest first, with the sender and the reply email.",
        content = [Content(schema = Schema(implementation = AdminInquiriesResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidFilter`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun list(
        @RequestParam(defaultValue = "received") status: String,
    ): AdminInquiriesResponse = inquiries.list(status)

    @GetMapping("/summary")
    @ApiResponse(
        responseCode = "200",
        description = "The count of 접수 inquiries, for the menu badge.",
        content = [Content(schema = Schema(implementation = InquirySummary::class))],
    )
    fun summary(): InquirySummary = inquiries.summary()

    @PostMapping("/{id}/handle")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "처리 완료, now or already.")
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `inquiryNotFound`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun handle(
        @PathVariable id: Long,
    ) = inquiries.handle(id, current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER))
}
