package mollu.archive.admin

import mollu.archive.account.AccountDbTest
import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.officialpicture.OfficialPictureMarkers
import mollu.archive.security.SecurityConfig
import mollu.archive.security.withCsrf
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.context.TestPropertySource
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.post
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * A saved request, and a cleared stop, set the fetch marker and write the wake file the fetch unit's
 * path unit watches; a refused request writes neither.
 */
@TestPropertySource(properties = ["mollu.official-pictures.request-folder=build/official-picture-requests-test"])
class AdminOfficialPictureWakeTest : AccountDbTest() {
    private val folder = Path.of("build/official-picture-requests-test")
    private var adminId = 0L

    @BeforeEach
    fun setUp() {
        Files.createDirectories(folder)
        for (name in listOf(OfficialPictureMarkers.WAKE, OfficialPictureMarkers.FETCH_PENDING)) {
            Files.deleteIfExists(folder.resolve(name))
        }
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
    }

    private fun post(page: String) =
        mockMvc.post("/api/v1/admin/official-pictures") {
            with(user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN))
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = """{"kind":"coupon","pictureUrl":"$PICTURE","pageUrl":"$page"}"""
        }

    private fun woken() =
        Files.exists(folder.resolve(OfficialPictureMarkers.WAKE)) &&
            Files.exists(folder.resolve(OfficialPictureMarkers.FETCH_PENDING))

    @Test
    fun `a saved request wakes the fetch, a refused one does not`() {
        post("https://example.com/notice").andExpect { status { isBadRequest() } }
        assertFalse(Files.exists(folder.resolve(OfficialPictureMarkers.WAKE)))
        assertFalse(Files.exists(folder.resolve(OfficialPictureMarkers.FETCH_PENDING)))

        post(PAGE).andExpect { status { isCreated() } }
        assertTrue(woken())
    }

    @Test
    fun `a cleared stop wakes the fetch`() {
        mockMvc
            .delete("/api/v1/admin/official-pictures/host-stops?host=dszw1qtcnsa5e.cloudfront.net") {
                with(user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertTrue(woken())
    }

    private companion object {
        const val PICTURE = "https://dszw1qtcnsa5e.cloudfront.net/made-up/a.png"
        const val PAGE = "https://forum.nexon.com/bluearchive/board_view?board=1&thread=2"
    }
}
