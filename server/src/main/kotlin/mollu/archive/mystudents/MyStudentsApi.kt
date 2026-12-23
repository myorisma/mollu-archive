package mollu.archive.mystudents

import io.swagger.v3.oas.annotations.media.Schema
import mollu.archive.tactic.document.MemberSpec
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.web.ErrorResponseException
import java.time.Instant
import java.time.LocalDate
import java.util.Optional

/** `GET /me/students` and the answer of every write: the member's owned students, by student ID. */
data class MyStudentsResponse(
    val students: List<MyStudent>,
)

data class MyStudent(
    val studentId: Int,
    /** The tactic member spec values (spec 6.3); a value not recorded is left out. */
    val spec: MemberSpec,
    /** 모집한 날; null when not known. */
    val recruitedOn: LocalDate?,
    val updatedAt: Instant,
)

/** `PUT /me/students`: upserts the listed students; the others are untouched (my students plan 4). */
data class MyStudentsRequest(
    val students: List<MyStudentInput>,
)

data class MyStudentInput(
    val studentId: Int,
    /** Replaces every stored value of the student. */
    val spec: MemberSpec,
    /** Left out: unchanged (none for a new student). `null`: cleared. */
    @field:Schema(types = ["string", "null"], format = "date", requiredMode = Schema.RequiredMode.NOT_REQUIRED)
    val recruitedOn: Optional<LocalDate>? = null,
)

/**
 * `POST /me/students/add`: adds the students not owned yet; owned ones are left as they are. [star]
 * left out: each student's initial grade. [recruitedOn] left out: today (KST).
 */
data class MyStudentsAddRequest(
    val studentIds: List<Int>,
    val star: Int? = null,
    val recruitedOn: LocalDate? = null,
)

/** `POST /me/students/remove`: takes the listed students out; one not owned is skipped. */
data class MyStudentsRemoveRequest(
    val studentIds: List<Int>,
)

enum class MyStudentsError(
    val status: HttpStatus,
    val code: String,
    val detail: String,
) {
    INVALID_STUDENT_SPEC(
        HttpStatus.BAD_REQUEST,
        "invalidStudentSpec",
        "A value is outside the tactic member ranges (spec 6.5); see field and reason.",
    ),
    STUDENT_NOT_FOUND(HttpStatus.BAD_REQUEST, "studentNotFound", "There is no such student; see field."),
    INVALID_STUDENTS(
        HttpStatus.BAD_REQUEST,
        "invalidStudents",
        "The list must be readable, with each student once and at most 500 a request.",
    ),
    MY_STUDENT_NOT_FOUND(HttpStatus.NOT_FOUND, "myStudentNotFound", "The member does not own this student."),
}

/**
 * Written by Spring MVC's problem+json handling, as [mollu.archive.recruitment.RecruitmentException].
 * [field] is the JSON Pointer of the value from the root of the body; [reason] a tactic reason code.
 */
class MyStudentsException(
    error: MyStudentsError,
    field: String? = null,
    reason: String? = null,
) : ErrorResponseException(
        error.status,
        ProblemDetail.forStatusAndDetail(error.status, error.detail).apply {
            setProperty("code", error.code)
            field?.let { setProperty("field", it) }
            reason?.let { setProperty("reason", it) }
        },
        null,
    )
