package mollu.archive.health

import mollu.archive.MigrationFiles
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get

@SpringBootTest
@AutoConfigureMockMvc
class HealthApiTest {
    @Autowired
    lateinit var mockMvc: MockMvc

    @Test
    fun `health reports the app name, the database and the migration version`() {
        mockMvc.get("/api/v1/health").andExpect {
            status { isOk() }
            jsonPath("$.app") { value("mollu-archive") }
            jsonPath("$.databaseConnected") { value(true) }
            jsonPath("$.migrationVersion") { value(MigrationFiles.latest.toString()) }
        }
    }
}
