package mollu.archive.ost

import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.OST_DAILY_PICKS
import mollu.archive.jooq.tables.references.OST_GROUPS
import mollu.archive.jooq.tables.references.OST_TRACKS
import mollu.archive.jooq.tables.references.OST_VIDEOS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticTestData
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.MockHttpServletRequestDsl
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The OST entry's admin API (plan 2026-12-26-ost-menu 8) through MockMvc and the security filters: the
 * draft's check, save, list and delete, the marks and daily rows a second save keeps, and hiding at each
 * level. Every name, address and video ID is made up.
 */
class AdminOstApiTest : TacticDbTest() {
    private val json = JsonMapper.builder().build()
    private var adminId = 0L

    @BeforeEach
    fun clearOst() {
        dsl.execute("truncate table ost_groups, ost_tracks, ost_videos, ost_daily_picks restart identity cascade")
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun body(response: MockHttpServletResponse): JsonNode =
        json.readTree(response.getContentAsString(Charsets.UTF_8))

    private fun JsonNode.items(): List<JsonNode> = (0 until size()).map { get(it) }

    private fun write(
        method: String,
        path: String,
        content: String? = null,
    ): ResultActionsDsl {
        val setup: MockHttpServletRequestDsl.() -> Unit = {
            with(admin())
            with(mockMvc.withCsrf())
            if (content != null) {
                contentType = MediaType.APPLICATION_JSON
                this.content = content
            }
        }
        return when (method) {
            "post" -> mockMvc.post(path, dsl = setup)
            "delete" -> mockMvc.delete(path, dsl = setup)
            else -> mockMvc.put(path, dsl = setup)
        }
    }

    private fun save(content: String) = write("put", ADMIN, content)

    private fun ok(actions: ResultActionsDsl): JsonNode =
        body(actions.andExpect { status { isOk() } }.andReturn().response)

    private fun saved(content: String): JsonNode = ok(save(content))

    private fun list(): JsonNode =
        body(mockMvc.get(ADMIN) { with(admin()) }.andExpect { status { isOk() } }.andReturn().response)

    private fun hide(
        path: String,
        hidden: Boolean = true,
    ) = write("put", path, """{"hidden": $hidden}""")

    private fun refusals(actions: ResultActionsDsl): List<String> {
        val response = actions.andExpect { problem(400, "ostRejected") }.andReturn().response
        return body(response)["errors"].items().map { "${it["reason"].asString()} ${it["path"].asString()}" }
    }

    @Test
    fun `a preview shows the draft as a save would store it and stores nothing`() {
        val answer = ok(write("post", "$ADMIN/preview", albumDraft()))
        assertFalse(answer["replaced"].asBoolean())
        val group = answer["group"]
        assertEquals("test-album", group["name"].asString())
        assertEquals("테스트 앨범", group["album"]["krName"].asString())
        assertEquals("テストアルバム", group["album"]["jpName"].asString())
        assertEquals("https://example.com/kr-all", group["album"]["kr"]["allServices"].asString())
        assertTrue(group["album"]["kr"]["spotify"].isNull)
        assertTrue(group["album"]["jp"].isNull)
        val titles = group["tracks"].items().map { it["title"].asString() }
        assertEquals(listOf("첫 곡", "둘째 곡", "일본만"), titles)
        val video = group["tracks"][0]["videos"][0]
        assertEquals(VIDEO_A, video["youtubeId"].asString())
        assertEquals("official", video["channel"].asString())
        assertEquals("day", video["bgm"].asString())
        assertEquals("2027-01-02", video["checkedOn"].asString())
        assertEquals(0, dsl.fetchCount(OST_GROUPS))
        assertEquals(0, dsl.fetchCount(OST_TRACKS))
    }

    @Test
    fun `the strict mapper refuses unknown fields, loose values and unknown channels`() {
        val cases =
            mapOf(
                albumDraft().replace("\"name\"", "\"extra\": 1, \"name\"") to "unknownProperty /extra",
                albumDraft().replace("\"krNumber\": 1", "\"krNumber\": \"1\"") to "invalidValue /tracks/0/krNumber",
                albumDraft().replace("\"channel\": \"official\"", "\"channel\": \"fan\"") to
                    "invalidValue /tracks/0/videos/0/channel",
                albumDraft().replace("\"playsInKorea\": true", "\"playsInKorea\": \"yes\"") to
                    "invalidValue /tracks/0/videos/0/playsInKorea",
                "{" to "malformedJson ",
            )
        for ((content, expected) in cases) {
            assertEquals(listOf(expected), refusals(save(content)), content)
        }
        assertEquals(0, dsl.fetchCount(OST_GROUPS))
    }

    @Test
    fun `the check refuses every broken field at once, each with its pointer`() {
        val draft =
            """
            {
              "name": "Bad Name",
              "album": {"krName": " ", "jpName": null, "jp": {"spotify": "http://example.com/jp", "youtube": null, "allServices": null}},
              "tracks": [
                {"title": "", "krNumber": 0, "studentId": 1, "videos": [
                  {"youtubeId": "short", "channel": "official", "kind": "loop", "bgm": "night", "playsInKorea": true, "checkedOn": "2027-13-01"}
                ]},
                {"title": "번호 없음", "videos": [
                  {"youtubeId": "$VIDEO_B", "channel": "mo2", "kind": "track", "bgm": "day", "playsInKorea": true, "checkedOn": "2027-01-02"},
                  {"youtubeId": "$VIDEO_B", "channel": "mo2", "kind": "loop", "playsInKorea": true, "checkedOn": "2027-01-02"}
                ]}
              ]
            }
            """.trimIndent()
        assertEquals(
            listOf(
                "invalidValue /name",
                "invalidText /album/krName",
                "invalidValue /album/jp",
                "invalidSourceUrl /album/jp/spotify",
                "invalidText /tracks/0/title",
                "numberOutOfRange /tracks/0/krNumber",
                "unknownStudent /tracks/0/studentId",
                "invalidValue /tracks/0/videos/0/youtubeId",
                "invalidValue /tracks/0/videos/0/bgm",
                "invalidDate /tracks/0/videos/0/checkedOn",
                "invalidValue /tracks/1/krNumber",
                "invalidValue /tracks/1/videos/0/bgm",
                "duplicateId /tracks/1/videos/1/youtubeId",
            ),
            refusals(save(draft)),
        )
        assertEquals(listOf("noEntries /tracks"), refusals(save("""{"name": "empty", "album": null, "tracks": []}""")))
        assertEquals(
            listOf("invalidValue /tracks/0/krNumber"),
            refusals(save(songsDraft().replace("\"studentId\"", "\"krNumber\": 1, \"studentId\""))),
        )
        assertEquals(
            listOf("duplicateId /tracks/1/krNumber"),
            refusals(save(albumDraft().replace("\"krNumber\": 2", "\"krNumber\": 1"))),
        )
        assertEquals(0, dsl.fetchCount(OST_GROUPS))
    }

    @Test
    fun `one day and one night BGM video over all drafts`() {
        saved(albumDraft())
        val other =
            """
            {"name": "other-songs", "album": null, "tracks": [
              {"title": "다른 곡", "videos": [
                {"youtubeId": "$VIDEO_C", "channel": "official", "kind": "track", "bgm": "day", "playsInKorea": true, "checkedOn": "2027-01-02"}
              ]}
            ]}
            """.trimIndent()
        assertEquals(listOf("bgmTaken /tracks/0/videos/0/bgm"), refusals(save(other)))
        // The same draft may move its own BGM to another track.
        val moved =
            albumDraft()
                .replace("\"bgm\": \"day\", ", "")
                .replace("\"playsInKorea\": false", "\"bgm\": \"day\", \"playsInKorea\": false")
        val answer = saved(moved)
        assertEquals("day", answer["group"]["tracks"][1]["videos"][0]["bgm"].asString())
        assertTrue(answer["group"]["tracks"][0]["videos"][0]["bgm"].isNull)
    }

    @Test
    fun `a second save keeps the hidden marks and the past daily rows`() {
        val first = saved(albumDraft())["group"]
        val trackIds = first["tracks"].items().map { it["id"].asLong() }
        val videoA = first["tracks"][0]["videos"][0]["id"].asLong()
        hide("$ADMIN/groups/test-album/hidden").andExpect { status { isNoContent() } }
        hide("$ADMIN/tracks/${trackIds[1]}/hidden").andExpect { status { isNoContent() } }
        hide("$ADMIN/videos/$videoA/hidden").andExpect { status { isNoContent() } }
        insertPick(LocalDate.of(2027, 1, 1), trackIds[0])
        insertPick(LocalDate.of(2027, 1, 2), trackIds[2])

        // The title fixed, the last track dropped, a second video added to the first track.
        val again =
            albumDraft()
                .replace("\"첫 곡\"", "\"첫 곡 (고침)\"")
                .replace(Regex(""",\s*\{"title": "일본만"[^\]]*\]\}"""), "")
                .replaceFirst(
                    "\"checkedOn\": \"2027-01-02\"}",
                    "\"checkedOn\": \"2027-01-02\"}, $LOOP_C",
                )
        val answer = saved(again)
        assertTrue(answer["replaced"].asBoolean())
        val group = answer["group"]
        assertTrue(group["hidden"].asBoolean())
        val tracks = group["tracks"].items()
        assertEquals(listOf(trackIds[0], trackIds[1]), tracks.map { it["id"].asLong() })
        assertEquals("첫 곡 (고침)", tracks[0]["title"].asString())
        assertEquals(listOf(false, true), tracks.map { it["hidden"].asBoolean() })
        assertEquals(listOf(VIDEO_A, VIDEO_C), tracks[0]["videos"].items().map { it["youtubeId"].asString() })
        assertEquals(videoA, tracks[0]["videos"][0]["id"].asLong())
        assertEquals(listOf(true, false), tracks[0]["videos"].items().map { it["hidden"].asBoolean() })

        val picks = dsl.selectFrom(OST_DAILY_PICKS).orderBy(OST_DAILY_PICKS.DAY).fetch()
        assertEquals(listOf(trackIds[0], null), picks.map { it.trackId })
        assertEquals(list()["groups"], json.createArrayNode().add(group))
    }

    @Test
    fun `the list goes by name and shows the MO2 switch`() {
        saved(albumDraft())
        saved(songsDraft())
        val answer = list()
        assertEquals(listOf("character-songs", "test-album"), answer["groups"].items().map { it["name"].asString() })
        val song = answer["groups"][0]["tracks"][0]
        assertEquals(TacticTestData.STRIKER_9001, song["studentId"].asInt())
        assertTrue(answer["groups"][0]["album"].isNull)
        assertFalse(answer["mo2Hidden"].asBoolean())

        hide("$ADMIN/mo2-hidden").andExpect { status { isNoContent() } }
        assertTrue(list()["mo2Hidden"].asBoolean())
        hide("$ADMIN/mo2-hidden").andExpect { status { isNoContent() } }
        assertEquals(1, dsl.fetchCount(OPERATION_FLAGS, OPERATION_FLAGS.FLAG.eq(OstDrafts.MO2_HIDDEN_FLAG)))
        hide("$ADMIN/mo2-hidden", hidden = false).andExpect { status { isNoContent() } }
        assertFalse(list()["mo2Hidden"].asBoolean())
    }

    @Test
    fun `hiding and showing each level, and unknown targets`() {
        val group = saved(albumDraft())["group"]
        val trackId = group["tracks"][0]["id"].asLong()
        val videoId = group["tracks"][0]["videos"][0]["id"].asLong()
        hide("$ADMIN/tracks/$trackId/hidden").andExpect { status { isNoContent() } }
        hide("$ADMIN/videos/$videoId/hidden").andExpect { status { isNoContent() } }
        assertTrue(dsl.fetchSingle(OST_TRACKS, OST_TRACKS.ID.eq(trackId)).hidden!!)
        assertTrue(dsl.fetchSingle(OST_VIDEOS, OST_VIDEOS.ID.eq(videoId)).hidden!!)
        hide("$ADMIN/tracks/$trackId/hidden", hidden = false).andExpect { status { isNoContent() } }
        assertFalse(dsl.fetchSingle(OST_TRACKS, OST_TRACKS.ID.eq(trackId)).hidden!!)

        hide("$ADMIN/groups/no-such/hidden").andExpect { problem(404, "ostNotFound") }
        hide("$ADMIN/tracks/999999/hidden").andExpect { problem(404, "ostNotFound") }
        hide("$ADMIN/videos/999999/hidden").andExpect { problem(404, "ostNotFound") }
        assertEquals(
            listOf("invalidValue /hidden"),
            refusals(write("put", "$ADMIN/videos/$videoId/hidden", """{"hidden": "yes"}""")),
        )
    }

    @Test
    fun `a delete takes the draft's tracks and videos and leaves the past daily rows`() {
        val trackId = saved(albumDraft())["group"]["tracks"][0]["id"].asLong()
        insertPick(LocalDate.of(2027, 1, 1), trackId)
        write("delete", "$ADMIN/groups/test-album").andExpect { status { isNoContent() } }
        assertEquals(0, dsl.fetchCount(OST_GROUPS))
        assertEquals(0, dsl.fetchCount(OST_TRACKS))
        assertEquals(0, dsl.fetchCount(OST_VIDEOS))
        assertNull(dsl.fetchSingle(OST_DAILY_PICKS).trackId)
        write("delete", "$ADMIN/groups/test-album").andExpect { problem(404, "ostNotFound") }
    }

    @Test
    fun `only the admin may use it, and writes need the CSRF token`() {
        val memberId = insertMember("ost-member")
        val member = user(memberId.toString()).roles(SecurityConfig.MEMBER)
        mockMvc.get(ADMIN) { with(member) }.andExpect { problem(403, SecurityProblems.FORBIDDEN) }
        mockMvc.get(ADMIN).andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .put(ADMIN) {
                with(admin())
                contentType = MediaType.APPLICATION_JSON
                content = albumDraft()
            }.andExpect { problem(403, SecurityProblems.CSRF) }
        assertEquals(0, dsl.fetchCount(OST_GROUPS))
    }

    private fun insertPick(
        day: LocalDate,
        trackId: Long,
    ) {
        dsl
            .insertInto(OST_DAILY_PICKS)
            .set(OST_DAILY_PICKS.DAY, day)
            .set(OST_DAILY_PICKS.TRACK_ID, trackId)
            .set(OST_DAILY_PICKS.ROUND, 1)
            .execute()
    }

    private companion object {
        const val ADMIN = "/api/v1/admin/ost"
        const val VIDEO_A = "AAAAAAAAAA1"
        const val VIDEO_B = "BBBBBBBBB-2"
        const val VIDEO_C = "CCCCCCCC_C3"

        /** A second video of the first track, MO2's 1-hour loop. */
        const val LOOP_C =
            """{"youtubeId": "$VIDEO_C", "channel": "mo2", "kind": "loop", "playsInKorea": true, "checkedOn": "2027-01-03"}"""

        /** A pair: two tracks both albums have, a third only the Japanese one has. */
        fun albumDraft(): String =
            """
            {
              "name": "test-album",
              "album": {
                "krName": "테스트 앨범",
                "jpName": "テストアルバム",
                "kr": {"spotify": null, "youtube": "https://example.com/kr-youtube", "allServices": "https://example.com/kr-all"}
              },
              "tracks": [
                {"title": "첫 곡", "artist": "테스트 작곡가", "krNumber": 1, "jpNumber": 1, "videos": [
                  {"youtubeId": "$VIDEO_A", "channel": "official", "kind": "track", "bgm": "day", "playsInKorea": true, "checkedOn": "2027-01-02"}
                ]},
                {"title": "둘째 곡", "otherTitle": "二曲目", "krNumber": 2, "jpNumber": 2, "videos": [
                  {"youtubeId": "$VIDEO_B", "channel": "official", "kind": "track", "playsInKorea": false, "checkedOn": "2027-01-02"}
                ]},
                {"title": "일본만", "jpNumber": 3, "videos": []}
              ]
            }
            """.trimIndent()

        fun songsDraft(): String =
            """
            {"name": "character-songs", "album": null, "tracks": [
              {"title": "테스트 캐릭터 송", "studentId": ${TacticTestData.STRIKER_9001}, "videos": [
                {"youtubeId": "$VIDEO_C", "channel": "official", "kind": "track", "playsInKorea": true, "checkedOn": "2027-01-02"}
              ]}
            ]}
            """.trimIndent()
    }
}
