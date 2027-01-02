package mollu.archive.account

import mollu.archive.jooq.tables.references.MEMBER_GAME_PROFILES
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor
import java.time.ZoneOffset
import kotlin.test.assertEquals

/**
 * The game profiles and 프로필 공개 (plan 2026-12-22 5.1 and 14): `PUT` and
 * `DELETE /me/game-profiles/...` (a text field), `PUT` and `DELETE /me/profile-public`, and what `GET /me` shows
 * of them. Made-up codes and nicknames only.
 */
class GameProfileApiTest : AccountDbTest() {
    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    private fun putProfile(
        id: Long?,
        server: String,
        body: String,
    ): ResultActionsDsl =
        mockMvc.put("/api/v1/me/game-profiles/$server") {
            id?.let { with(member(it)) }
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }

    private fun clear(
        id: Long?,
        path: String,
    ): ResultActionsDsl =
        mockMvc.delete("/api/v1/me/$path") {
            id?.let { with(member(it)) }
            with(mockMvc.withCsrf())
        }

    private fun turnOn(id: Long?): ResultActionsDsl =
        mockMvc.put("/api/v1/me/profile-public") {
            id?.let { with(member(it)) }
            with(mockMvc.withCsrf())
        }

    private fun rows(): Int = dsl.fetchCount(MEMBER_GAME_PROFILES)

    @Test
    fun `each server keeps its own profile, stored as the game shows it, Korea first`() {
        val id = insertMember("gp-servers")
        putProfile(id, "jp", """{"friendCode":"hijk lmno","autoAccept":false}""").andExpect { status { isOk() } }
        val body = """{"friendCode":" abcd efgh ","ingameNickname":"  지어낸 닉네임  ","autoAccept":true}"""
        putProfile(id, "kr", body)
            .andExpect {
                status { isOk() }
                jsonPath("$.gameProfiles.length()") { value(2) }
                jsonPath("$.gameProfiles[0].server") { value("kr") }
                jsonPath("$.gameProfiles[0].friendCode") { value("ABCDEFGH") }
                // Trimmed at the ends, the inner space kept.
                jsonPath("$.gameProfiles[0].ingameNickname") { value("지어낸 닉네임") }
                jsonPath("$.gameProfiles[0].autoAccept") { value(true) }
                jsonPath("$.gameProfiles[1].server") { value("jp") }
                jsonPath("$.gameProfiles[1].friendCode") { value("HIJKLMNO") }
                jsonPath("$.gameProfiles[1].ingameNickname") { doesNotExist() }
                jsonPath("$.gameProfiles[1].autoAccept") { value(false) }
                jsonPath("$.friendCode") { doesNotExist() }
            }
    }

    @Test
    fun `a field left out stays, an empty text or a DELETE clears one, and an empty profile is deleted`() {
        val id = insertMember("gp-clear")
        putProfile(id, "kr", """{"friendCode":"ABCDEFGH","ingameNickname":"닉","autoAccept":true}""")
            .andExpect { status { isOk() } }
        putProfile(id, "kr", """{"autoAccept":false}""").andExpect {
            jsonPath("$.gameProfiles[0].friendCode") { value("ABCDEFGH") }
            jsonPath("$.gameProfiles[0].ingameNickname") { value("닉") }
            jsonPath("$.gameProfiles[0].autoAccept") { value(false) }
        }
        putProfile(id, "kr", """{"ingameNickname":"  "}""").andExpect {
            jsonPath("$.gameProfiles[0].ingameNickname") { doesNotExist() }
        }
        // Clearing what is empty is fine.
        clear(id, "game-profiles/jp/ingameNickname").andExpect { status { isOk() } }
        assertEquals(1, rows())

        // Auto-accept, once said, stays: the profile keeps it when the code goes.
        clear(id, "game-profiles/kr/friendCode").andExpect {
            status { isOk() }
            jsonPath("$.gameProfiles[0].friendCode") { doesNotExist() }
            jsonPath("$.gameProfiles[0].autoAccept") { value(false) }
        }
        assertEquals(1, rows())

        // A profile with nothing left is deleted.
        putProfile(id, "jp", """{"friendCode":"ABCDEFGH"}""").andExpect { status { isOk() } }
        clear(id, "game-profiles/jp/friendCode").andExpect {
            jsonPath("$.gameProfiles.length()") { value(1) }
        }
        assertEquals(1, rows())
    }

    @Test
    fun `a field that breaks its rule is 400 with its code, and nothing of the request is kept`() {
        val id = insertMember("gp-rules")
        val refused =
            listOf(
                """{"friendCode":"ABCDE"}""" to AccountError.INVALID_FRIEND_CODE,
                // Exactly eight letters for both servers until Japan's format is confirmed (plan 14, Q2).
                """{"friendCode":"ABCDEFG"}""" to AccountError.INVALID_FRIEND_CODE,
                """{"friendCode":"ABCDEFGHI"}""" to AccountError.INVALID_FRIEND_CODE,
                """{"friendCode":"ABCD1234"}""" to AccountError.INVALID_FRIEND_CODE,
                """{"ingameNickname":"${"가".repeat(21)}"}""" to AccountError.INVALID_INGAME_NICKNAME,
                """{"ingameNickname":"두\n줄"}""" to AccountError.INVALID_INGAME_NICKNAME,
                """{"ingameNickname":"닉\u200B"}""" to AccountError.INVALID_INGAME_NICKNAME,
                // The valid code before it is not kept either.
                """{"friendCode":"ABCDEFGH","ingameNickname":"${"가".repeat(21)}"}""" to
                    AccountError.INVALID_INGAME_NICKNAME,
            )
        for (server in listOf("kr", "jp")) {
            refused.forEach { (body, error) -> putProfile(id, server, body).andExpect { problem(400, error.code) } }
        }
        assertEquals(0, rows())

        // 20 characters fit, counted in code points.
        val twenty = "\uD83D\uDE00".repeat(20)
        putProfile(id, "kr", """{"ingameNickname":"$twenty"}""").andExpect {
            jsonPath("$.gameProfiles[0].ingameNickname") { value(twenty) }
        }
    }

    @Test
    fun `an unknown server or field is 404, and a guest is 401`() {
        val id = insertMember("gp-unknown")
        putProfile(id, "global", """{"friendCode":"ABCDEFGH"}""").andExpect {
            problem(404, AccountError.GAME_PROFILE_NOT_FOUND.code)
        }
        val notFound = AccountError.GAME_PROFILE_NOT_FOUND.code
        clear(id, "game-profiles/global/friendCode").andExpect { problem(404, notFound) }
        clear(id, "game-profiles/kr/memberCode").andExpect { problem(404, notFound) }
        // Auto-accept is changed, never emptied.
        clear(id, "game-profiles/kr/autoAccept").andExpect { problem(404, notFound) }

        putProfile(null, "kr", """{"friendCode":"ABCDEFGH"}""").andExpect { status { isUnauthorized() } }
        clear(null, "game-profiles/kr/friendCode").andExpect { status { isUnauthorized() } }
        turnOn(null).andExpect { status { isUnauthorized() } }
        clear(null, "profile-public").andExpect { status { isUnauthorized() } }
        assertEquals(0, rows())
    }

    @Test
    fun `프로필 공개 turns on and off, each also when it already was`() {
        val id = insertMember("gp-public")
        turnOn(id).andExpect { jsonPath("$.profilePublic") { value(true) } }
        turnOn(id).andExpect { jsonPath("$.profilePublic") { value(true) } }
        assertEquals(true, dsl.fetchValue(USERS.PROFILE_PUBLIC, USERS.ID.eq(id)))
        clear(id, "profile-public").andExpect { jsonPath("$.profilePublic") { value(false) } }
        clear(id, "profile-public").andExpect { jsonPath("$.profilePublic") { value(false) } }
    }

    @Test
    fun `under 쓰기 정지 a member can only show less`() {
        val id = insertMember("gp-suspended")
        putProfile(id, "kr", """{"friendCode":"ABCDEFGH","autoAccept":true}""").andExpect { status { isOk() } }
        turnOn(id).andExpect { status { isOk() } }
        dsl
            .update(USERS)
            .set(USERS.WRITE_SUSPENDED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .where(USERS.ID.eq(id))
            .execute()

        putProfile(id, "kr", """{"friendCode":"HIJKLMNO"}""").andExpect { problem(403, "writeSuspended") }
        putProfile(id, "jp", """{"autoAccept":false}""").andExpect { problem(403, "writeSuspended") }
        turnOn(id).andExpect { problem(403, "writeSuspended") }
        assertEquals("ABCDEFGH", dsl.fetchValue(MEMBER_GAME_PROFILES.FRIEND_CODE))
        assertEquals(1, rows())

        clear(id, "game-profiles/kr/friendCode").andExpect { status { isOk() } }
        clear(id, "profile-public").andExpect { jsonPath("$.profilePublic") { value(false) } }
        turnOn(id).andExpect { problem(403, "writeSuspended") }
        assertEquals(true, dsl.fetchValue(MEMBER_GAME_PROFILES.AUTO_ACCEPT))
    }

    @Test
    fun `a code stored under the older range is kept and shown, and leaving deletes the profiles`() {
        val id = insertMember("gp-legacy")
        dsl
            .insertInto(MEMBER_GAME_PROFILES)
            .set(MEMBER_GAME_PROFILES.USER_ID, id)
            .set(MEMBER_GAME_PROFILES.SERVER, "kr")
            .set(MEMBER_GAME_PROFILES.FRIEND_CODE, "ABCDEF")
            .set(MEMBER_GAME_PROFILES.UPDATED_AT, clock.now().atOffset(ZoneOffset.UTC))
            .execute()
        putProfile(id, "kr", """{"ingameNickname":"닉"}""").andExpect {
            jsonPath("$.gameProfiles[0].friendCode") { value("ABCDEF") }
        }

        dsl.deleteFrom(USERS).where(USERS.ID.eq(id)).execute()
        assertEquals(0, rows())
    }
}
