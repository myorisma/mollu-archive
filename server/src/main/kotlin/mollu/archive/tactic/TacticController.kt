package mollu.archive.tactic

import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.security.CurrentMember
import mollu.archive.security.Viewer
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.method.HandlerMethod
import java.net.URI
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * The tactic API (plan step 6, section 7). Reading is open to anyone under the read rule of spec
 * 3.3; the rest is for members, with the CSRF token (SecurityConfig), and the author check is the
 * service's. The fork and the likes (plan step 11, section 6) are members' writes
 * too, on a tactic they may read; they take no body.
 *
 * The bodies are read and written by the strict mapper ([TacticJsonBody], [TacticJsonHttpConfig]).
 * The errors are [TacticProblem]s in application/problem+json, written by Boot's mapper. The
 * handlers below belong to this controller only: they come before the global problem+json
 * handling, which keeps answering every other API.
 */
@RestController
@RequestMapping("/api/v1/tactics")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class TacticController(
    private val service: TacticService,
    private val reactions: TacticReactionService,
    private val current: CurrentMember,
) {
    @PostMapping
    @ApiResponse(
        responseCode = "201",
        description = "A private tactic with an empty document and revision 0. `Location` is its address.",
        content = [MediaContent(schema = Schema(implementation = CreateTacticResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `tacticRejected`, with `errors`: the boss conditions break spec 6.5, " +
                "or the body is not readable.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun createTactic(
        @RequestBody body: CreateTacticRequest,
    ): ResponseEntity<CreateTacticResponse> {
        val created = service.create(viewer().memberId, body)
        return ResponseEntity.created(URI.create("/api/v1/tactics/${created.publicId}")).body(created)
    }

    @GetMapping("/{publicId}")
    @ApiResponse(
        responseCode = "200",
        description = "The tactic, without its revision and draft.",
        content = [MediaContent(schema = Schema(implementation = TacticResponse::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `tacticNotFound`. No such tactic, or one the viewer may not read.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    fun tactic(
        @PathVariable publicId: String,
    ): TacticResponse = service.read(publicId, current.viewer())

    @GetMapping("/{publicId}/edit")
    @ApiResponse(
        responseCode = "200",
        description = "For the author: the revision, the saved content and the draft, from one row.",
        content = [MediaContent(schema = Schema(implementation = TacticEditResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `notAuthor`. The viewer may read the tactic but did not write it.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `tacticNotFound`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    fun tacticForEdit(
        @PathVariable publicId: String,
    ): TacticEditResponse = service.readForEdit(publicId, viewer())

    @PutMapping("/{publicId}")
    @ApiResponse(
        responseCode = "200",
        description = "Saved: the new revision. The draft is emptied.",
        content = [MediaContent(schema = Schema(implementation = SaveTacticResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `tacticRejected`, with `errors`: the content breaks spec 6.5, " +
                "or the body is not readable.",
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
        responseCode = "409",
        description = "`code`: `revisionConflict`, with `currentRevision` when it is known. Read the tactic again.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    fun saveTactic(
        @PathVariable publicId: String,
        @RequestBody body: SaveTacticRequest,
    ): SaveTacticResponse = service.save(publicId, viewer(), body)

    @PutMapping("/{publicId}/draft")
    @ApiResponse(
        responseCode = "200",
        description = "The draft is kept, and the revision raised.",
        content = [MediaContent(schema = Schema(implementation = SaveDraftResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `draftRejected`, with `errors`: the draft is not an object, too large, holds forbidden " +
                "text or a number that would not read back, or the body is not readable.",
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
        responseCode = "409",
        description = "`code`: `revisionConflict`, with `currentRevision` when it is known. Read the tactic again.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    fun saveTacticDraft(
        @PathVariable publicId: String,
        @RequestBody body: SaveDraftRequest,
    ): SaveDraftResponse = service.saveDraft(publicId, viewer(), body)

    @DeleteMapping("/{publicId}/draft")
    @ApiResponse(
        responseCode = "200",
        description =
            "The draft is gone. The revision is raised when there was a draft; with none, nothing " +
                "changed and it is the current one.",
        content = [MediaContent(schema = Schema(implementation = DiscardDraftResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `tacticRejected`, with `errors`: `invalidValue` at `/revision` when it is missing " +
                "or not a whole number of at least 0.",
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
        responseCode = "409",
        description =
            "`code`: `revisionConflict`, with `currentRevision` when it is known, also when there is no " +
                "draft. Read the tactic again.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    fun discardTacticDraft(
        @PathVariable publicId: String,
        // Text, read here: Spring's own conversion would answer a missing or non-number value
        // without the tactic API's problem. A DELETE carries no body (spec 8).
        @Parameter(
            description = "The revision the screen read.",
            required = true,
            schema = Schema(type = "integer", format = "int64", minimum = "0"),
        )
        @RequestParam(required = false)
        revision: String?,
    ): DiscardDraftResponse = service.discardDraft(publicId, viewer(), revisionOf(revision))

    @PatchMapping("/{publicId}/visibility")
    @ApiResponse(
        responseCode = "200",
        description = "The new visibility and the first publish time. The revision and `updatedAt` stay.",
        content = [MediaContent(schema = Schema(implementation = VisibilityResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `tacticRejected`, with `errors`: `publishConditionUnmet` when the visibility is not " +
                "`private` and the saved content has no title or no student, or the body is not readable.",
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
    fun changeTacticVisibility(
        @PathVariable publicId: String,
        @RequestBody body: ChangeVisibilityRequest,
    ): VisibilityResponse = service.changeVisibility(publicId, viewer(), body.visibility)

    @DeleteMapping("/{publicId}")
    @ApiResponse(responseCode = "204", description = "Deleted, with its party summary.")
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
    fun deleteTactic(
        @PathVariable publicId: String,
    ): ResponseEntity<Void> {
        service.delete(publicId, viewer())
        return ResponseEntity.noContent().build()
    }

    @PostMapping("/{publicId}/fork")
    @ApiResponse(
        responseCode = "201",
        description =
            "A private copy for the member, revision 0, with this tactic as its original. " +
                "`Location` is its address; the screen opens its editor.",
        content = [MediaContent(schema = Schema(implementation = CreateTacticResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description =
            "`code`: `tacticHidden` (the viewer may read the tactic, as its author or an admin, but it is " +
                "hidden) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `tacticNotFound`. No such tactic, or one the viewer may not read.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    fun forkTactic(
        @PathVariable publicId: String,
    ): ResponseEntity<CreateTacticResponse> {
        val fork = service.fork(publicId, viewer())
        return ResponseEntity.created(URI.create("/api/v1/tactics/${fork.publicId}")).body(fork)
    }

    @PutMapping("/{publicId}/like")
    @ApiResponse(
        responseCode = "200",
        description = "The member likes it, also when they did already. The tactic's like count after it.",
        content = [MediaContent(schema = Schema(implementation = LikeResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `tacticNotFound`. No such tactic, or one the viewer may not read.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    fun likeTactic(
        @PathVariable publicId: String,
    ): LikeResponse = reactions.like(publicId, viewer(), liked = true)

    @DeleteMapping("/{publicId}/like")
    @ApiResponse(
        responseCode = "200",
        description = "The member's like is gone, also when there was none. The tactic's like count after it.",
        content = [MediaContent(schema = Schema(implementation = LikeResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `tacticNotFound`. No such tactic, or one the viewer may not read.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = TacticProblem::class))],
    )
    fun unlikeTactic(
        @PathVariable publicId: String,
    ): LikeResponse = reactions.like(publicId, viewer(), liked = false)

    @ExceptionHandler(TacticException::class)
    fun tacticProblem(error: TacticException): ResponseEntity<TacticProblem> =
        problem(TacticProblem.of(error.code, error.errors, error.currentRevision))

    /**
     * The strict mapper refused the body (plan step 6, section 4 "오류로 바꾸기"). The parser stops at
     * the first problem, so there is one error. A draft request answers `draftRejected`.
     */
    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun unreadableBody(
        error: HttpMessageNotReadableException,
        handler: HandlerMethod,
    ): ResponseEntity<TacticProblem> {
        val code =
            if (handler.method.name == DRAFT_HANDLER) {
                TacticProblemCode.DRAFT_REJECTED
            } else {
                TacticProblemCode.TACTIC_REJECTED
            }
        return problem(TacticProblem.of(code, listOf(TacticJsonErrors.errorOf(error.cause))))
    }

    /** The `revision` query parameter: a whole number of at least 0, written in plain digits. */
    private fun revisionOf(text: String?): Long =
        text?.takeIf { it.isNotEmpty() && it.all { c -> c in '0'..'9' } }?.toLongOrNull()
            ?: throw TacticException(
                TacticProblemCode.TACTIC_REJECTED,
                listOf(TacticError(TacticReason.INVALID_VALUE, "/revision")),
            )

    private fun problem(body: TacticProblem): ResponseEntity<TacticProblem> =
        ResponseEntity
            .status(body.status)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body)

    /**
     * The security rules let only members write. A member login whose number does not parse is no
     * member: 401, as the account API answers it.
     */
    private fun viewer(): Viewer = current.viewer() ?: throw AccountException(AccountError.NOT_A_MEMBER)

    private companion object {
        const val PROBLEM_JSON = MediaType.APPLICATION_PROBLEM_JSON_VALUE

        /** The draft save's handler: its unreadable body is a refused draft. */
        val DRAFT_HANDLER: String = TacticController::saveTacticDraft.name
    }
}
