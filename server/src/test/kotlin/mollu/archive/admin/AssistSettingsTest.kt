package mollu.archive.admin

import mollu.archive.account.AccountDbTest
import mollu.archive.account.AppSettings
import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.APP_SETTINGS
import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.withCsrf
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.json.JsonCompareMode
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor

/**
 * 조력자 찾기 설정 (assist board plan 5.4, 5.5, 14 R2): three numbers on the `app_settings` row,
 * read and changed through `/admin/settings` with the sign-up switch. A `PUT` changes only the
 * fields it gives; each assist number is a whole number from 1 to 100; one `setAssistSetting`
 * log row per changed number.
 */
class AssistSettingsTest : AccountDbTest() {
    private var adminId = 0L

    @BeforeEach
    fun setUp() {
        putDefaults()
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
    }

    /** The run's schema is shared: the next class reads the migration's numbers. */
    @AfterEach
    fun putDefaults() {
        dsl
            .update(APP_SETTINGS)
            .set(APP_SETTINGS.ASSIST_LEND_MAX, 10.toShort())
            .set(APP_SETTINGS.ASSIST_SEEK_MAX, 5.toShort())
            .set(APP_SETTINGS.ASSIST_REPORT_THRESHOLD, 5.toShort())
            .where(APP_SETTINGS.ID.eq(AppSettings.ID))
            .execute()
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun change(
        body: String,
        who: RequestPostProcessor? = admin(),
    ): ResultActionsDsl =
        mockMvc.put(PATH) {
            who?.let { with(it) }
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }

    /** Sign-up open, then the three numbers. */
    private fun stored(): List<Any> {
        val row = dsl.selectFrom(APP_SETTINGS).fetchSingle()
        return listOf(
            row.signupOpen!!,
            row.assistLendMax!!.toInt(),
            row.assistSeekMax!!.toInt(),
            row.assistReportThreshold!!.toInt(),
        )
    }

    private fun logged(): List<List<Any?>> =
        dsl
            .select(
                MODERATION_ACTIONS.ADMIN_ID,
                MODERATION_ACTIONS.TARGET_TEXT,
                MODERATION_ACTIONS.ACTION,
                MODERATION_ACTIONS.REASON,
            ).from(MODERATION_ACTIONS)
            .orderBy(MODERATION_ACTIONS.ID)
            .fetch()
            .map { listOf(it.value1(), it.value2(), it.value3(), it.value4()) }

    @Test
    fun `the admin reads the plan's defaults beside the sign-up switch`() {
        mockMvc.get(PATH) { with(admin()) }.andExpect {
            status { isOk() }
            content {
                json(
                    """{"signupOpen":false,"assistLendMax":10,"assistSeekMax":5,"assistReportThreshold":5}""",
                    JsonCompareMode.STRICT,
                )
            }
        }
    }

    @Test
    fun `a member gets 403 and a guest 401, and nothing changes`() {
        val member = insertMember("plain-member")
        val asMember = user(member.toString()).roles(SecurityConfig.MEMBER)
        mockMvc.get(PATH) { with(asMember) }.andExpect { status { isForbidden() } }
        change("""{"assistLendMax":1}""", asMember).andExpect { status { isForbidden() } }
        change("""{"assistLendMax":1}""", null).andExpect { status { isUnauthorized() } }
        assertEquals(DEFAULTS, stored())
    }

    @Test
    fun `the admin saves the numbers given, each change logged once, and sign-up stays closed`() {
        change("""{"assistLendMax":12,"assistSeekMax":5,"assistReportThreshold":3}""").andExpect {
            status { isOk() }
            content {
                json(
                    """{"signupOpen":false,"assistLendMax":12,"assistSeekMax":5,"assistReportThreshold":3}""",
                    JsonCompareMode.STRICT,
                )
            }
        }
        assertEquals(listOf(false, 12, 5, 3), stored())
        assertEquals(
            listOf(
                listOf(adminId, "조력자 찾기 설정", "setAssistSetting", "assist_lend_max 10 → 12"),
                listOf(adminId, "조력자 찾기 설정", "setAssistSetting", "assist_report_threshold 5 → 3"),
            ),
            logged(),
        )
    }

    @Test
    fun `a field left out keeps its value, and the sign-up switch alone leaves the numbers`() {
        change("""{"assistSeekMax":7}""").andExpect { status { isOk() } }
        assertEquals(listOf(false, 10, 7, 5), stored())
        change("""{"signupOpen":true}""").andExpect { status { isOk() } }
        assertEquals(listOf(true, 10, 7, 5), stored())
        assertEquals(listOf("assist_seek_max 5 → 7", "open"), logged().map { it[3] })
    }

    @Test
    fun `a number outside 1 to 100 is 400 invalidAssistSettings, and nothing is saved`() {
        listOf(
            """{"assistLendMax":0}""",
            """{"assistSeekMax":101}""",
            """{"signupOpen":true,"assistReportThreshold":-1}""",
        ).forEach { body ->
            change(body).andExpect {
                status { isBadRequest() }
                content { contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON) }
                jsonPath("$.code") { value("invalidAssistSettings") }
            }
        }
        change("""{"assistLendMax":null}""").andExpect {
            status { isBadRequest() }
            jsonPath("$.code") { value("invalidSettings") }
        }
        assertEquals(DEFAULTS, stored())
        assertEquals(0, logged().size)
    }

    private companion object {
        const val PATH = "/api/v1/admin/settings"
        val DEFAULTS = listOf(false, 10, 5, 5)
    }
}
