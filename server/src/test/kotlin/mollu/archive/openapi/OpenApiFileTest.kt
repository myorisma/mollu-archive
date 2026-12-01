package mollu.archive.openapi

import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.assertEquals

/**
 * Produces the OpenAPI document through MockMvc (no port is opened).
 * - mode "write" (`gradlew exportOpenApi`): writes openapi/openapi.json.
 * - mode "check" (`gradlew test`): fails when the file differs from what the code produces now.
 */
@SpringBootTest
@AutoConfigureMockMvc
class OpenApiFileTest {
    @Autowired
    lateinit var mockMvc: MockMvc

    private val file: Path = Path.of(System.getProperty("mollu.openApiFile"))
    private val mode: String = System.getProperty("mollu.openApiMode", "check")

    @Test
    fun `openapi file matches the code`() {
        val current =
            mockMvc
                .get("/v3/api-docs")
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8)
                .replace("\r\n", "\n")
                .trimEnd() + "\n"

        if (mode == "write") {
            Files.createDirectories(file.parent)
            Files.writeString(file, current)
            return
        }
        val saved = if (Files.exists(file)) Files.readString(file).replace("\r\n", "\n") else ""
        assertEquals(saved, current, "openapi.json is stale. Run: mollu generate")
    }
}
