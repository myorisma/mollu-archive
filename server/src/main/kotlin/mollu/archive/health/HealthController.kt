package mollu.archive.health

import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import org.springframework.beans.factory.annotation.Value
import org.springframework.dao.DataAccessException
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

data class HealthResponse(
    /** `spring.application.name`. */
    val app: String,
    val databaseConnected: Boolean,
    /** The newest migration Flyway applied. Null when the database cannot be reached. */
    val migrationVersion: String?,
)

/**
 * 200 when the database answers, 503 when it does not. The body is the same in both cases, so the
 * screen can show what is wrong. The deploy script only looks at the status.
 */
@RestController
@RequestMapping("/api/v1")
class HealthController(
    private val jdbc: JdbcClient,
    @Value("\${spring.application.name}") private val appName: String,
) {
    @GetMapping("/health")
    @ApiResponse(
        responseCode = "200",
        description = "The database answers.",
        content = [Content(schema = Schema(implementation = HealthResponse::class))],
    )
    @ApiResponse(
        responseCode = "503",
        description = "The database does not answer.",
        content = [Content(schema = Schema(implementation = HealthResponse::class))],
    )
    fun health(): ResponseEntity<HealthResponse> =
        try {
            ResponseEntity.ok(HealthResponse(appName, databaseConnected = true, migrationVersion = appliedVersion()))
        } catch (_: DataAccessException) {
            ResponseEntity
                .status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(HealthResponse(appName, databaseConnected = false, migrationVersion = null))
        }

    // No schema name: the connection's search path decides, in tests too.
    private fun appliedVersion(): String? =
        jdbc
            .sql(
                """
                select version from flyway_schema_history
                where success and version is not null
                order by installed_rank desc
                limit 1
                """.trimIndent(),
            ).query(String::class.java)
            .optional()
            .orElse(null)
}
