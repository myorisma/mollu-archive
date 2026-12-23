package mollu.archive.mystudents

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.security.CurrentMember
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/**
 * 내 학생 (my students plan 4; spec 8): members only, own rows only (SecurityConfig), open while
 * writing is suspended (private, plan 1).
 */
@RestController
@RequestMapping("/api/v1/me/students")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class MyStudentsController(
    private val service: MyStudentsService,
    private val current: CurrentMember,
) {
    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "The member's owned students, by student ID.",
        content = [Content(schema = Schema(implementation = MyStudentsResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun list(): MyStudentsResponse = service.list(memberId())

    @PutMapping
    @ApiResponse(
        responseCode = "200",
        description = "Saved; the whole list.",
        content = [Content(schema = Schema(implementation = MyStudentsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidStudentSpec` (with `field`, a JSON Pointer from the body root, and `reason`, a " +
                "tactic reason code), `studentNotFound` (with `field`) or `invalidStudents`; nothing is saved.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun upsert(
        @RequestBody body: MyStudentsRequest,
    ): MyStudentsResponse = service.upsert(memberId(), body)

    @PostMapping("/add")
    @ApiResponse(
        responseCode = "200",
        description = "The students not owned yet are added; the whole list.",
        content = [Content(schema = Schema(implementation = MyStudentsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidStudentSpec` (`field` `/star`), `studentNotFound` (with `field`) or " +
                "`invalidStudents`; nothing is saved.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun add(
        @RequestBody body: MyStudentsAddRequest,
    ): MyStudentsResponse = service.add(memberId(), body)

    @PostMapping("/remove")
    @ApiResponse(
        responseCode = "200",
        description = "The owned students listed are removed with every value; the whole list.",
        content = [Content(schema = Schema(implementation = MyStudentsResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `studentNotFound` (with `field`) or `invalidStudents`; nothing is removed.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun remove(
        @RequestBody body: MyStudentsRemoveRequest,
    ): MyStudentsResponse = service.remove(memberId(), body)

    @DeleteMapping("/{studentId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "Removed.")
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `csrf`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `myStudentNotFound`.",
        content = [Content(mediaType = PROBLEM, schema = Schema(implementation = ProblemDetail::class))],
    )
    fun delete(
        @PathVariable studentId: Int,
    ) = service.delete(memberId(), studentId)

    /** A body that cannot be read, such as one with a null student or a null ID. */
    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun unreadableBody(): ProblemDetail = MyStudentsException(MyStudentsError.INVALID_STUDENTS).body

    private fun memberId(): Long = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)

    private companion object {
        const val PROBLEM = MediaType.APPLICATION_PROBLEM_JSON_VALUE
    }
}
