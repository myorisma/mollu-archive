package mollu.archive.admin

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.picture.CardPictures
import mollu.archive.security.CurrentMember
import mollu.archive.security.SecurityConfig
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import io.swagger.v3.oas.annotations.media.Content as MediaContent

data class FindCardPictureRequest(
    /** The picture's address, large or thumbnail, as the answers give it. */
    val url: String,
)

data class FoundCardPictureResponse(
    val pictureId: String,
    val thumbUrl: String,
    val url: String,
    /** Null for a picture not attached yet. */
    val tacticPublicId: String?,
    /** The live rows the removal would cover, this one included. */
    val familySize: Int,
)

data class RemoveCardPictureRequest(
    val pictureId: String,
    /** Optional (legal D2): logged with the count, 1-500 characters. */
    val reason: String? = null,
)

data class RemoveCardPictureResponse(
    /** The rows removed: the picture and its family. */
    val removed: Int,
)

/** A refusal of 그림 지우기: `notPictureAddress` (400) or `pictureNotFound` (404). */
data class AdminPictureProblem(
    val title: String,
    val status: Int,
    val detail: String,
    val code: String,
)

class AdminPictureException(
    val status: HttpStatus,
    val code: String,
    val detail: String,
) : RuntimeException(code)

/**
 * 그림 지우기 (Step 14b; card pictures plan 8, PR 7; spec 7 `/admin/card-pictures`, 8; design
 * standard 54): find a card picture by its address whatever the tactic's visibility, then remove it
 * and its family by ID. Admins only, with CSRF: the request rules allow `/api/v1/admin` to admins,
 * and method security says it a second time here.
 */
@RestController
@RequestMapping("/api/v1/admin/card-pictures")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminCardPictureController(
    private val pictures: CardPictures,
    private val current: CurrentMember,
) {
    @PostMapping("/find-by-address")
    @ApiResponse(
        responseCode = "200",
        description = "The picture: its thumbnail, the tactic's public ID and the family's size. Changes nothing.",
        content = [MediaContent(schema = Schema(implementation = FoundCardPictureResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `notPictureAddress`.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = AdminPictureProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `pictureNotFound`. No live picture has that address.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = AdminPictureProblem::class),
            ),
        ],
    )
    @Transactional(readOnly = true)
    fun findCardPicture(
        @RequestBody body: FindCardPictureRequest,
    ): FoundCardPictureResponse {
        val found =
            try {
                pictures.findByAddress(body.url)
            } catch (_: IllegalArgumentException) {
                throw notPictureAddress()
            } ?: throw notFound()
        return FoundCardPictureResponse(
            pictureId = found.pictureId,
            thumbUrl = found.thumbUrl,
            url = found.url,
            tacticPublicId = found.tacticPublicId,
            familySize = found.familySize,
        )
    }

    @PostMapping("/remove")
    @ApiResponse(
        responseCode = "200",
        description = "Removed with its family; one moderation log line.",
        content = [MediaContent(schema = Schema(implementation = RemoveCardPictureResponse::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `pictureNotFound`. The picture is no longer live.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = AdminPictureProblem::class),
            ),
        ],
    )
    @Transactional
    fun removeCardPicture(
        @RequestBody body: RemoveCardPictureRequest,
    ): RemoveCardPictureResponse {
        val admin = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)
        val reason = body.reason?.let { AdminMemberController.reasonOf(SuspensionRequest(it)) }
        return RemoveCardPictureResponse(pictures.removeFamily(body.pictureId, admin, reason) ?: throw notFound())
    }

    @ExceptionHandler(AdminPictureException::class)
    fun problem(error: AdminPictureException): ResponseEntity<AdminPictureProblem> =
        ResponseEntity
            .status(error.status)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(AdminPictureProblem(error.status.reasonPhrase, error.status.value(), error.detail, error.code))

    /** A body that is not `{ url }`: not an address either. */
    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun unreadable(): ResponseEntity<AdminPictureProblem> = problem(notPictureAddress())

    private companion object {
        const val PROBLEM_JSON = MediaType.APPLICATION_PROBLEM_JSON_VALUE

        fun notPictureAddress() =
            AdminPictureException(HttpStatus.BAD_REQUEST, "notPictureAddress", "The address is no card picture's.")

        fun notFound() =
            AdminPictureException(HttpStatus.NOT_FOUND, "pictureNotFound", "No live card picture is there.")
    }
}
