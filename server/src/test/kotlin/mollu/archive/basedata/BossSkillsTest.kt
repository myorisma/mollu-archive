package mollu.archive.basedata

import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.basedata.schaledb.copy
import mollu.archive.jooq.tables.references.BOSS_SKILLS
import mollu.archive.jooq.tables.references.BOSS_SKILL_DESCRIPTIONS
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.postgresql.util.PSQLException
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/**
 * 보스 스킬 (spec 11.1 "Exception: boss skill text", V75): the import stores the made-up fixture's
 * skills per boss, `GET /bosses/{key}/skills` gives them in order, and `game_text_hidden`
 * `boss_skills` makes the import write none, clear the stored ones, and the API give null.
 */
@AutoConfigureMockMvc
class BossSkillsTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    // detail_pictures is not in the base data truncate: no test sees another's icon rows.
    @BeforeEach
    fun clearIcons() {
        dsl.execute("delete from detail_pictures where kind = 'boss_skill'")
    }

    private fun stored() =
        dsl
            .selectFrom(BOSS_SKILLS)
            .orderBy(BOSS_SKILLS.BOSS_KEY, BOSS_SKILLS.POSITION)
            .fetch()
            .map { "${it.bossKey} ${it.position} ${it.name} / ${it.description}" }

    private fun hide() {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('game_text_hidden', 'boss_skills', 'test', now())",
        )
    }

    private fun refused(
        state: String,
        constraint: String,
        sql: String,
    ) {
        val error = assertFailsWith<RuntimeException>(sql) { dsl.execute(sql) }
        val cause =
            generateSequence<Throwable>(error) { it.cause }
                .filterIsInstance<PSQLException>()
                .firstOrNull()
        assertEquals(state, cause?.sqlState, sql)
        assertEquals(constraint, cause?.serverErrorMessage?.constraint, sql)
    }

    private fun skillsJson(key: String) =
        mockMvc
            .get("/api/v1/bosses/$key/skills")
            .andExpect { status { isOk() } }
            .andReturn()
            .response.contentAsString

    @Test
    fun `the import stores each boss's skills in SchaleDB's order, and a second run keeps them`() {
        runImport()
        val expected =
            listOf(
                "alpha 0 가짜 스킬 / 가짜 설명",
                "alpha 1 가짜 스킬 둘 / <b:가짜 능력치>이 오르는 가짜 설명!",
            )
        assertEquals(expected, stored())
        runImport()
        assertEquals(expected, stored())
    }

    @Test
    fun `the API gives the skills in order with kind and texts, an empty list without any, 404 for an unknown boss`() {
        runImport()
        assertEquals(
            """{"skills":[{"name":"가짜 스킬","description":"가짜 설명","kind":"ex","descriptions":[""" +
                """{"difficulty":"normal","description":"가짜 설명"},{"difficulty":"hard","description":"가짜 설명"}],""" +
                """"iconUrl":null},""" +
                """{"name":"가짜 스킬 둘","description":"<b:가짜 능력치>이 오르는 가짜 설명!","kind":"passive",""" +
                """"descriptions":[{"difficulty":"normal","description":"약한 가짜 설명"},""" +
                """{"difficulty":"hard","description":"<b:가짜 능력치>이 오르는 가짜 설명!"}],"iconUrl":null}]}""",
            skillsJson("alpha"),
        )
        assertEquals("""{"skills":[]}""", skillsJson("bravo"))
        mockMvc.get("/api/v1/bosses/nope/skills").andExpect { status { isNotFound() } }
    }

    private fun picture(
        code: String,
        takenDown: Boolean = false,
    ) {
        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, taken_down, created_at, updated_at) " +
                "values ('boss_skill', ?, ?, ?, now(), now())",
            code,
            "bosses/skill-icon/$code-000000000000.png",
            takenDown,
        )
    }

    private fun iconUrls(key: String) =
        BaseDataJson.mapper
            .readTree(skillsJson(key))
            .get("skills")
            .values()
            .map { it.get("iconUrl").takeUnless { url -> url.isNull }?.stringValue() }

    @Test
    fun `the import stores each skill's Icon in lower case, and the API gives a filled icon's address`() {
        runImport()
        assertEquals(
            listOf("skillicon_fake_ex01", "skillicon_fake_passive02"),
            dsl
                .selectFrom(BOSS_SKILLS)
                .orderBy(BOSS_SKILLS.POSITION)
                .fetch()
                .map { it.icon },
        )
        assertEquals(listOf(null, null), iconUrls("alpha"), "no picture before the fill")

        picture("skillicon_fake_ex01")
        picture("skillicon_fake_passive02", takenDown = true)
        assertEquals(listOf("/images/bosses/skill-icon/skillicon_fake_ex01-000000000000.png", null), iconUrls("alpha"))

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'bosses/skill-icon/', 'test', now())",
        )
        assertEquals(listOf(null, null), iconUrls("alpha"), "the prefix taken down")

        // V84: a boss skill icon's key is under bosses/skill-icon/.
        refused(
            "23514",
            "detail_pictures_key_check",
            "insert into detail_pictures (kind, code, storage_key, created_at, updated_at) " +
                "values ('boss_skill', 'x', 'students/skill-icon/x-000000000000.png', now(), now())",
        )
    }

    @Test
    fun `the API takes only a boss_skill row with a key, not another kind's row of the same code`() {
        dsl.execute("delete from detail_pictures where code in ('skillicon_fake_ex01', 'skillicon_fake_passive02')")
        runImport()
        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, created_at, updated_at) values " +
                "('skill', 'skillicon_fake_ex01', 'students/skill-icon/skillicon_fake_ex01-000000000000.png', " +
                "now(), now()), " +
                "('boss_skill', 'skillicon_fake_passive02', null, now(), now())",
        )
        try {
            assertEquals(listOf(null, null), iconUrls("alpha"))
        } finally {
            dsl.execute("delete from detail_pictures where kind = 'skill' and code = 'skillicon_fake_ex01'")
        }
    }

    @Test
    fun `with the takedown flag the API gives null at once, and the import clears and writes none`() {
        runImport()
        hide()
        assertEquals("""{"skills":null}""", skillsJson("alpha"))
        assertTrue(stored().isNotEmpty(), "stored until the next import")

        runImport()
        assertEquals(emptyList(), stored())
        assertEquals(0, dsl.fetchCount(BOSS_SKILL_DESCRIPTIONS), "the texts per difficulty go with them")
        assertEquals("""{"skills":null}""", skillsJson("alpha"))

        dsl.execute("delete from operation_flags")
        runImport()
        assertEquals(2, stored().size, "reopening: the next import fills them again")
    }

    @Test
    fun `without usable RaidSkills the import keeps the stored skills`() {
        runImport()
        val raids = String(SchaleDbFixtures.read("raids.min.json")).replace(""""RaidSkills": {""", """"Renamed": {""")
        runImport(SchaleDbSource { SchaleDbFixtures.files().copy(raids = raids.toByteArray()) })
        assertEquals(2, stored().size, "a renamed RaidSkills does not empty every boss")
    }

    @Test
    fun `V75 lets game_text_hidden take the boss_skills scope, and boss_skills rows need a boss`() {
        hide()
        refused(
            "23514",
            "operation_flags_scope_check",
            "insert into operation_flags (flag, scope, note, set_at) values ('game_text_hidden', 'boss_skill', 'test', now())",
        )
        refused(
            "23503",
            "boss_skills_boss_key_fkey",
            "insert into boss_skills (boss_key, position, name, description) values ('nope', 0, 'a', 'b')",
        )
    }
}
