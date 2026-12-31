package mollu.archive

import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.core.io.ClassPathResource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import kotlin.test.assertEquals

/** The production profile itself cannot start here (it logs to /var/log), so its file is read. */
class ProdProfileTest {
    private val prod =
        YamlPropertiesFactoryBean()
            .apply { setResources(ClassPathResource("application-prod.yml")) }
            .getObject()!!

    @Test
    fun `production listens on the machine only and closes the API document`() {
        assertEquals("127.0.0.1", prod.getProperty("server.address"))
        assertEquals("native", prod.getProperty("server.forward-headers-strategy"))
        assertEquals("false", prod.getProperty("springdoc.api-docs.enabled"))
    }

    @Test
    fun `production sends the session cookie over https only`() {
        // Plan step 5, section 9, test 10 (spec 10, step 5, caution 4). HttpOnly, SameSite and the
        // 14 days come from application.yml (SessionSettingsTest).
        assertEquals("true", prod.getProperty("server.servlet.session.cookie.secure"))
    }

    @Test
    fun `production needs Google sign-in and the admin, and has no test-only address`() {
        // Plan step 5, section 9, test 10. AuthPropertiesTest checks what required does.
        assertEquals("true", prod.getProperty("mollu.auth.required"))
        // Production reads application.yml as well, so neither file may point to a fake provider.
        val base =
            YamlPropertiesFactoryBean()
                .apply { setResources(ClassPathResource("application.yml")) }
                .getObject()!!
        for (properties in listOf(prod, base)) {
            val testOnly =
                properties.stringPropertyNames().filter {
                    (it.startsWith("mollu.auth.google.") || it.startsWith("mollu.auth.discord.")) && it.endsWith("-uri")
                }
            assertEquals(emptyList(), testOnly)
        }
        assertEquals("\${GOOGLE_CLIENT_ID:}", base.getProperty("mollu.auth.google.client-id"))
        assertEquals("\${GOOGLE_CLIENT_SECRET:}", base.getProperty("mollu.auth.google.client-secret"))
        assertEquals("\${DISCORD_CLIENT_ID:}", base.getProperty("mollu.auth.discord.client-id"))
        assertEquals("\${DISCORD_CLIENT_SECRET:}", base.getProperty("mollu.auth.discord.client-secret"))
    }

    @Test
    fun `production keeps search engines out until the opening`() {
        // Plan 2026-12-31-search-opening, S4: written out, so the opening is one visible change here.
        assertEquals("closed", prod.getProperty("mollu.search-engines.indexing"))
    }

    @Test
    fun `production's passkeys belong to the production domain`() {
        assertEquals("mollu-archive.app", prod.getProperty("mollu.auth.passkey.rp-id"))
        assertEquals("https://mollu-archive.app", prod.getProperty("mollu.auth.passkey.allowed-origins"))
    }
}

@SpringBootTest(properties = ["springdoc.api-docs.enabled=false"])
@AutoConfigureMockMvc
class ApiDocsClosedTest {
    @Autowired
    lateinit var mockMvc: MockMvc

    @Test
    fun `a closed API document is 404, not the screen`() {
        mockMvc.get("/v3/api-docs").andExpect { status { isNotFound() } }
    }
}
