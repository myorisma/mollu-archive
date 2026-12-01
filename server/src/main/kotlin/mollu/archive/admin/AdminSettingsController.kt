package mollu.archive.admin

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AppSettings
import mollu.archive.account.AppSettingsRepository
import mollu.archive.security.SecurityConfig
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

data class AdminSettingsResponse(
    val signupOpen: Boolean,
)

/**
 * The app's settings for the admin (plan step 5, section 6). Reading only: changing them (`PUT`)
 * comes with the admin screens in step 14; until then sign-up is opened and closed in SQL.
 *
 * The request rules allow every path under `/api/v1/admin` to admins only already. Method security says it a
 * second time here, so a mistake in one of the two does not open it.
 */
@RestController
@RequestMapping("/api/v1/admin")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminSettingsController(
    private val settings: AppSettingsRepository,
) {
    @GetMapping("/settings")
    @ApiResponse(
        responseCode = "200",
        description = "The settings.",
        content = [Content(schema = Schema(implementation = AdminSettingsResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden`. Not the admin.",
        content = [
            Content(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun adminSettings(): AdminSettingsResponse =
        AdminSettingsResponse(signupOpen = settings.findById(AppSettings.ID).orElseThrow().signupOpen)
}
