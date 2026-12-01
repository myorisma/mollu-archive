package mollu.archive.health

import org.junit.jupiter.api.Test
import org.springframework.http.HttpStatus
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.jdbc.datasource.DriverManagerDataSource
import kotlin.test.assertEquals

class HealthControllerTest {
    @Test
    fun `health is 503 with the same body shape when the database does not answer`() {
        // Nothing listens on port 1, so the connection is refused at once.
        val unreachable =
            JdbcClient.create(
                DriverManagerDataSource("jdbc:postgresql://127.0.0.1:1/none", "none", "none"),
            )

        val response = HealthController(unreachable, "mollu-archive").health()

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, response.statusCode)
        assertEquals(HealthResponse("mollu-archive", databaseConnected = false, migrationVersion = null), response.body)
    }
}
