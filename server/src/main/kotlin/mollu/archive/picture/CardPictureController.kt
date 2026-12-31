package mollu.archive.picture

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.security.CurrentMember
import mollu.archive.tactic.TacticException
import mollu.archive.tactic.TacticProblem
import mollu.archive.tactic.TacticProblemCode
import mollu.archive.tactic.tacticProblemResponse
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.core.Ordered
import org.springframework.core.annotation.Order
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestPart
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.multipart.MaxUploadSizeExceededException
import org.springframework.web.multipart.MultipartFile
import org.springframework.web.multipart.support.MissingServletRequestPartException
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * The card picture upload (Step 14b, card pictures plan 4; spec 8). The only endpoint that takes
 * `multipart/form-data` ([MultipartOnlyForPicturesFilter]); the picture is the part `file`. Its
 * name and type are not looked at: the codec reads the signature.
 */
@RestController
@RequestMapping("/api/v1/tactics")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class CardPictureController(
    private val service: CardPictureService,
    private val current: CurrentMember,
) {
    @PostMapping("/{publicId}/pictures", consumes = [MediaType.MULTIPART_FORM_DATA_VALUE])
    @ApiResponse(
        responseCode = "201",
        description =
            "The picture, re-encoded: the large one (long side at most 1600) and the thumbnail (at most 320). " +
                "Pending until a save puts its ID on a card. `stored` is false until the files reached the " +
                "asset store.",
        content = [MediaContent(schema = Schema(implementation = CardPictureResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `pictureFormat` (not a readable JPEG, PNG or WebP, or no part `file`) or `picturePixels` " +
                "(over 8,388,608 pixels).",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `notAuthor` (the viewer may read the tactic but did not write it) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `tacticNotFound`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    @ApiResponse(
        responseCode = "413",
        description = "`code`: `pictureTooLarge`. The request is over 8 MiB.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    @ApiResponse(
        responseCode = "429",
        description =
            "`code`: `pictureQuota` (the tactic's saved document or stored draft names 5 pending pictures, " +
                "uploaded and not saved yet; or the member has 200 pending pictures or 50 MiB of them over all " +
                "tactics, named or not; the daily cleanup removes those no document or draft names a day or more " +
                "after their upload) or " +
                "`pictureHourly` (the member tried 20 uploads in the last hour, refused ones included).",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    @ApiResponse(
        responseCode = "503",
        description =
            "`code`: `pictureBusy`. Other pictures are being decoded; try again after `Retry-After` seconds.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    fun uploadCardPicture(
        @PathVariable publicId: String,
        @RequestPart("file") file: MultipartFile,
    ): ResponseEntity<CardPictureResponse> {
        val viewer = current.viewer() ?: throw AccountException(AccountError.NOT_A_MEMBER)
        if (file.size > CardPictureCodec.MAX_BYTES) throw PictureRejectedException(PictureRejection.TOO_LARGE)
        val picture = service.upload(publicId, viewer) { file.bytes }
        return ResponseEntity.status(HttpStatus.CREATED).body(picture)
    }

    @ExceptionHandler(TacticException::class)
    fun tacticProblem(error: TacticException): ResponseEntity<TacticProblem> = tacticProblemResponse(error)

    @ExceptionHandler(PictureRejectedException::class)
    fun pictureRejected(error: PictureRejectedException): ResponseEntity<TacticProblem> =
        tacticProblemResponse(
            TacticException(
                when (error.rejection) {
                    PictureRejection.TOO_LARGE -> TacticProblemCode.PICTURE_TOO_LARGE
                    PictureRejection.PIXELS -> TacticProblemCode.PICTURE_PIXELS
                    PictureRejection.FORMAT -> TacticProblemCode.PICTURE_FORMAT
                },
            ),
        )

    @ExceptionHandler(PictureBusyException::class)
    fun pictureBusy(): ResponseEntity<TacticProblem> {
        val answer = tacticProblemResponse(TacticException(TacticProblemCode.PICTURE_BUSY))
        return ResponseEntity
            .status(answer.statusCode)
            .headers(answer.headers)
            .header(HttpHeaders.RETRY_AFTER, service.retryAfterSeconds.toString())
            .body(answer.body)
    }

    @ExceptionHandler(MissingServletRequestPartException::class)
    fun noFile(): ResponseEntity<TacticProblem> =
        tacticProblemResponse(TacticException(TacticProblemCode.PICTURE_FORMAT))

    private companion object {
        const val PROBLEM_JSON = MediaType.APPLICATION_PROBLEM_JSON_VALUE
    }
}

/**
 * A multipart request over the 8 MiB limits (`spring.servlet.multipart.*`) fails while the request
 * is parsed, before a controller is chosen, so the controller's handlers never see it. Only the
 * picture upload gets that far ([MultipartOnlyForPicturesFilter]): the answer is its
 * `pictureTooLarge`. Before Boot's own problem+json handling, which would answer without a code.
 */
@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class CardPictureUploadLimitAdvice {
    @ExceptionHandler(MaxUploadSizeExceededException::class)
    fun tooLarge(): ResponseEntity<TacticProblem> =
        tacticProblemResponse(TacticException(TacticProblemCode.PICTURE_TOO_LARGE))
}
