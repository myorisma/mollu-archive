package mollu.archive.admin

import mollu.archive.account.AccountDbTest
import mollu.archive.account.Role
import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.jooq.tables.references.EVENT_PICTURES
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_HOST_STOPS
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_REQUESTS
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.OffsetDateTime
import kotlin.test.assertEquals

/**
 * 공식 그림 받기 through MockMvc and the security filters (official picture fetch plan, section 3):
 * the request is checked and saved as waiting, nothing is fetched, and every refusal has its reason.
 * Every address is made up on the real host names.
 */
class AdminOfficialPictureApiTest : AccountDbTest() {
    private val json = JsonMapper.builder().build()
    private var adminId = 0L

    @BeforeEach
    fun setUp() {
        dsl.execute("truncate table official_picture_host_stops, operation_flags, event_pictures, game_events cascade")
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        dsl
            .insertInto(GAME_EVENTS)
            .set(GAME_EVENTS.EVENT_ID, 801)
            .set(GAME_EVENTS.RUN_TYPE, "first")
            .set(GAME_EVENTS.JP_STARTS_AT, OffsetDateTime.parse("2026-01-01T00:00:00Z"))
            .set(GAME_EVENTS.JP_ENDS_AT, OffsetDateTime.parse("2026-01-15T00:00:00Z"))
            .set(GAME_EVENTS.CREATED_AT, OffsetDateTime.now())
            .set(GAME_EVENTS.UPDATED_AT, OffsetDateTime.now())
            .execute()
    }

    private fun post(
        body: String,
        asAdmin: Boolean = true,
    ): ResultActionsDsl =
        mockMvc.post(PATH) {
            if (asAdmin) with(user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN))
            if (!asAdmin) cookie(memberSessionCookie(insertMember("someone"), Role.MEMBER))
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }

    private fun request(
        kind: String = "coupon",
        target: String? = null,
        picture: String = PICTURE,
        page: String = PAGE,
    ) = """{"kind":"$kind",${target?.let { "\"target\":\"$it\"," } ?: ""}"pictureUrl":"$picture","pageUrl":"$page"}"""

    private fun refusal(body: String): String {
        val response = post(body).andExpect { problem(400, "officialPictureRejected") }.andReturn().response
        val error = json.readTree(response.getContentAsString(Charsets.UTF_8))["errors"][0]
        return "${error["reason"].asString()} ${error["path"].asString()}"
    }

    private fun list(): JsonNode =
        json.readTree(
            mockMvc
                .get(PATH) { with(user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )

    @Test
    fun `a request is saved as waiting with its host, and listed newest first`() {
        post(request()).andExpect { status { isCreated() } }
        post(request("key_art", "801")).andExpect { status { isCreated() } }
        post(request("main_chapter", "kr-p2-vol9-madeup-c1")).andExpect { status { isCreated() } }

        val rows = dsl.selectFrom(OFFICIAL_PICTURE_REQUESTS).orderBy(OFFICIAL_PICTURE_REQUESTS.ID).fetch()
        assertEquals(listOf("waiting"), rows.map { it.state }.distinct())
        assertEquals(listOf(null, "801", "kr-p2-vol9-madeup-c1"), rows.map { it.target })
        assertEquals("dszw1qtcnsa5e.cloudfront.net", rows[0].pictureHost)
        assertEquals(adminId, rows[0].requestedBy)
        val listed = list()["requests"]
        assertEquals(
            listOf("main_chapter", "key_art", "coupon"),
            (0 until listed.size()).map { listed[it]["kind"].asString() },
        )
    }

    @Test
    fun `each refusal names its reason and stores nothing`() {
        assertEquals("pictureNotAllowed /pictureUrl", refusal(request(picture = "https://example.com/a.png")))
        assertEquals("pictureNotAllowed /pictureUrl", refusal(request(picture = PICTURE.replace("https", "http"))))
        assertEquals("pageNotOfficial /pageUrl", refusal(request(page = "https://example.com/notice")))
        assertEquals("invalidKind /kind", refusal(request(kind = "banner")))
        assertEquals("invalidKind /kind", refusal("not json"))
        assertEquals("invalidTarget /target", refusal(request(target = "801")))
        assertEquals("invalidTarget /target", refusal(request("key_art")))
        assertEquals("invalidTarget /target", refusal(request("key_art", "0801")))
        assertEquals("unknownEvent /target", refusal(request("key_art", "802")))
        assertEquals("invalidTarget /target", refusal(request("main_chapter", "Not A Name")))
        assertEquals(0, dsl.fetchCount(OFFICIAL_PICTURE_REQUESTS))
    }

    @Test
    fun `a taken-down prefix or target is refused when the request is saved`() {
        dsl
            .insertInto(OPERATION_FLAGS)
            .set(OPERATION_FLAGS.FLAG, AssetTakedown.FLAG)
            .set(OPERATION_FLAGS.SCOPE, AssetPrefixes.COUPON_PICTURE)
            .set(OPERATION_FLAGS.SET_AT, OffsetDateTime.now())
            .execute()
        dsl
            .insertInto(EVENT_PICTURES)
            .set(EVENT_PICTURES.EVENT_ID, 801)
            .set(EVENT_PICTURES.KIND, "key_art")
            .set(EVENT_PICTURES.TAKEN_DOWN, true)
            .set(EVENT_PICTURES.CREATED_AT, OffsetDateTime.now())
            .set(EVENT_PICTURES.UPDATED_AT, OffsetDateTime.now())
            .execute()

        assertEquals("takenDown ", refusal(request()))
        assertEquals("takenDown ", refusal(request("key_art", "801")))
        assertEquals(0, dsl.fetchCount(OFFICIAL_PICTURE_REQUESTS))
    }

    @Test
    fun `a stopped host is listed and one call clears it`() {
        dsl
            .insertInto(OFFICIAL_PICTURE_HOST_STOPS)
            .set(OFFICIAL_PICTURE_HOST_STOPS.HOST, "pbs.twimg.com")
            .set(OFFICIAL_PICTURE_HOST_STOPS.STATUS, 429)
            .set(OFFICIAL_PICTURE_HOST_STOPS.STOPPED_AT, OffsetDateTime.now())
            .execute()
        assertEquals(
            "pbs.twimg.com 429",
            list()["hostStops"][0].let { "${it["host"].asString()} ${it["status"].asInt()}" },
        )

        mockMvc
            .delete("$PATH/host-stops?host=pbs.twimg.com") {
                with(user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }

        assertEquals(0, list()["hostStops"].size())
    }

    @Test
    fun `a member is refused`() {
        post(request(), asAdmin = false).andExpect { status { isForbidden() } }
    }

    private companion object {
        const val PATH = "/api/v1/admin/official-pictures"
        const val PICTURE = "https://dszw1qtcnsa5e.cloudfront.net/made-up/a.png"
        const val PAGE = "https://forum.nexon.com/bluearchive/board_view?board=1&thread=2"
    }
}
