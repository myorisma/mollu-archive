package mollu.archive.basedata

import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.ExecuteContext
import org.jooq.ExecuteListener
import org.jooq.JSON
import org.jooq.impl.DefaultExecuteListenerProvider
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ObjectNode
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The Step 12 fields of `GET /students` and the detail blocks of `GET /students/{id}` (plan A6.1,
 * A6.2, A7), over a made-up stored detail: the fields equal the stored values, each text flag nulls
 * only its kind, a taken-down prefix or row nulls its URLs, and `alts` drops ids we do not list.
 */
@AutoConfigureMockMvc
class StudentDetailApiTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    @BeforeEach
    fun stored() {
        dsl.execute("truncate table detail_pictures")
        runImport()
        dsl
            .update(STUDENTS)
            .set(STUDENTS.SCHOOL, "MadeUpSchool")
            .set(STUDENTS.CLUB, "MadeUpClub")
            .set(STUDENTS.WEAPON_TYPE, "SR")
            .set(STUDENTS.STREET_ADAPTATION, 0.toShort())
            .set(STUDENTS.OUTDOOR_ADAPTATION, 5.toShort())
            .set(STUDENTS.INDOOR_ADAPTATION, 3.toShort())
            .set(STUDENTS.RECRUIT_KIND, "limited")
            // 91003 and 91001 are listed; 99999 is not and is dropped.
            .set(STUDENTS.FAVOR_ALTS, arrayOf<Int?>(91003, 99999, 91001))
            .set(STUDENTS.DETAIL, JSON.valueOf(StudentDetailJson.write(DETAIL)))
            .where(STUDENTS.ID.eq(ID))
            .execute()
        dsl
            .update(STUDENTS)
            .set(STUDENTS.IMAGE_KEY, "students/icon/91003-0123456789ab.webp")
            .where(STUDENTS.ID.eq(91003))
            .execute()
        listOf(
            "school" to "MadeUpSchool" to "ui/school/a.png",
            "weapon" to "Weapon_Made_Up" to "students/weapon/b.png",
            "skill" to "Skill_Ex_Made_Up" to "students/skill-icon/c.png",
            "skill" to "Skill_Normal_Made_Up" to "students/skill-icon/d.png",
            "equipment" to "Hat_T2" to "items/equipment/e.png",
            "gear" to "$ID" to "items/gear/f.png",
            "gift" to "5001" to "items/gift/g.png",
        ).forEach { (kindCode, key) -> picture(kindCode.first, kindCode.second, key) }
    }

    @AfterEach
    fun clearPictures() {
        dsl.execute("truncate table detail_pictures")
    }

    @Test
    fun `the list reads no detail blob`() {
        val statements = statementsOf { getJson("/api/v1/students") }
        assertTrue(statements.any { "\"students\"" in it }, "the list reads students: $statements")
        statements.forEach {
            assertTrue("\"detail\"" !in it && "\"favor_alts\"" !in it, "no detail columns in: $it")
        }
    }

    @Test
    fun `the list carries the filter fields as stored, null until the import has them`() {
        val students = getJson("/api/v1/students").get("students").values().associateBy { it.get("id").asInt() }
        val one = students.getValue(ID)
        assertEquals("MadeUpSchool", one.get("school").stringValue())
        assertEquals("SR", one.get("weaponType").stringValue())
        assertEquals(
            mapOf("street" to "d", "outdoor" to "ss", "indoor" to "a"),
            one.get("terrain").properties().associate { it.key to it.value.stringValue() },
        )
        assertEquals("limited", one.get("recruitKind").stringValue())

        dsl
            .update(STUDENTS)
            .setNull(STUDENTS.INDOOR_ADAPTATION)
            .where(STUDENTS.ID.eq(ID))
            .execute()
        assertTrue(getJson("/api/v1/students/$ID").get("terrain").isNull, "no terrain until all three are known")
    }

    @Test
    fun `the detail carries the stored family name, null without one`() {
        assertTrue(getJson("/api/v1/students/$ID").get("familyName").isNull)

        dsl
            .update(STUDENTS)
            .set(STUDENTS.FAMILY_NAME, "가짜성")
            .where(STUDENTS.ID.eq(ID))
            .execute()
        assertEquals("가짜성", getJson("/api/v1/students/$ID").get("familyName").stringValue())
        val listed = getJson("/api/v1/students").get("students").values().first { it.get("id").asInt() == ID }
        assertTrue(listed.get("familyName") == null, "the list does not carry it")
    }

    @Test
    fun `a club code with no name gives a null clubName`() {
        dsl
            .update(STUDENTS)
            .set(STUDENTS.DETAIL, JSON.valueOf(StudentDetailJson.write(DETAIL.copy(clubName = null))))
            .where(STUDENTS.ID.eq(ID))
            .execute()
        val one = getJson("/api/v1/students/$ID")
        assertEquals("MadeUpClub", one.get("club").stringValue())
        assertTrue(one.get("clubName").isNull)
    }

    @Test
    fun `the detail blocks equal the stored detail, with picture URLs from the filled rows`() {
        val one = getJson("/api/v1/students/$ID")
        assertEquals("/images/ui/school/a.png", one.get("schoolEmblemUrl").stringValue())
        assertEquals("MadeUpClub", one.get("club").stringValue())
        assertEquals("가짜동아리", one.get("clubName").stringValue())
        assertEquals(
            listOf(91003 to "/images/students/icon/91003-0123456789ab.webp", 91001 to null),
            one.get("alts").values().map {
                it.get("id").asInt() to it.get("imageUrl").takeUnless(JsonNode::isNull)?.stringValue()
            },
        )
        assertEquals(
            getJson("/api/v1/students")
                .get("students")
                .values()
                .first { it.get("id").asInt() == 91003 }
                .get("name"),
            one.get("alts").get(0).get("name"),
        )

        val profile = one.get("profile")
        assertEquals("3학년", profile.get("schoolYear").stringValue())
        assertEquals("성우", profile.get("voiceActor").stringValue())
        assertEquals("취미", profile.get("hobby").stringValue())
        assertEquals("소개", profile.get("intro").stringValue())

        assertEquals(1200, one.get("stats").get("attack100").asInt())
        assertEquals(
            listOf(listOf(1, 2)),
            one.get("stats").get("bondStatValues").values().map { r ->
                r.values().map { it.asInt() }
            },
        )

        val weapon = one.get("weapon")
        assertEquals("SR", weapon.get("type").stringValue())
        assertEquals("무기", weapon.get("name").stringValue())
        assertEquals("/images/students/weapon/b.png", weapon.get("imageUrl").stringValue())
        assertEquals("indoor", weapon.get("adaptationTerrain").stringValue())
        assertEquals(500, weapon.get("attack100").asInt())

        val slot = one.get("equipment").get(0)
        assertEquals("Hat", slot.get("category").stringValue())
        assertEquals(listOf("모자1", "모자2"), slot.get("tiers").values().map { it.get("name").stringValue() })
        assertEquals(
            listOf(null, "/images/items/equipment/e.png"),
            slot.get("tiers").values().map { it.get("iconUrl").takeUnless(JsonNode::isNull)?.stringValue() },
        )

        val gear = one.get("gear")
        assertEquals("애용품", gear.get("name").stringValue())
        assertEquals("/images/items/gear/f.png", gear.get("iconUrl").stringValue())
        assertEquals(listOf(15, 20), gear.get("bondRanks").values().map { it.asInt() })

        // Stored out of order; sent in screen order.
        assertEquals(
            listOf("normal", "ex", "enhancedPlus"),
            one.get("skills").values().map { it.get("kind").stringValue() },
        )
        val ex = one.get("skills").get(1)
        assertEquals("EX 스킬", ex.get("name").stringValue())
        assertEquals(listOf(3, 3, 4), ex.get("cost").values().map { it.asInt() })
        assertEquals("/images/students/skill-icon/c.png", ex.get("iconUrl").stringValue())
        assertTrue(
            one
                .get("skills")
                .get(2)
                .get("iconUrl")
                .isNull,
            "no picture row, no URL",
        )

        assertEquals(
            listOf(Triple(5001, "선물1", "best"), Triple(5002, "선물2", "like")),
            one.get("favoriteGifts").values().map {
                Triple(it.get("id").asInt(), it.get("name").stringValue(), it.get("grade").stringValue())
            },
        )
        assertEquals(
            "/images/items/gift/g.png",
            one
                .get("favoriteGifts")
                .get(0)
                .get("iconUrl")
                .stringValue(),
        )
    }

    @Test
    fun `each text flag nulls only its kind's text, and the numbers stay`() {
        val full = getJson("/api/v1/students/$ID")
        val texts =
            mapOf(
                "skills" to
                    listOf(0, 1).flatMap { i -> listOf("name", "description", "parameters").map { "/skills/$i/$it" } },
                "weapon" to listOf("/weapon/name", "/weapon/description"),
                "profile" to listOf("/profile/hobby", "/profile/intro"),
                "equipment" to listOf("/equipment/0/tiers/0/name", "/equipment/0/tiers/1/name"),
                "gear" to listOf("/gear/name"),
                "gifts" to listOf("/favoriteGifts/0/name", "/favoriteGifts/1/name"),
            )
        for ((kind, paths) in texts) {
            dsl.execute("delete from operation_flags")
            dsl.execute(
                "insert into operation_flags (flag, scope, note, set_at) values ('game_text_hidden', ?, 'test', now())",
                kind,
            )
            val one = getJson("/api/v1/students/$ID")
            paths.forEach { assertTrue(one.at(it).isNull, "$kind hides $it") }
            // Every other field is as before.
            val expected = full.deepCopy()
            paths.forEach { path ->
                (expected.at(path.substringBeforeLast('/')) as ObjectNode)
                    .putNull(path.substringAfterLast('/'))
            }
            assertEquals(expected, one, "$kind nulls only its own text")
        }
    }

    @Test
    fun `a taken-down prefix or picture row has no URL`() {
        takeDown("students/skill-icon/")
        val one = getJson("/api/v1/students/$ID")
        assertTrue(one.get("skills").values().all { it.get("iconUrl").isNull }, "skill icons taken down")
        assertEquals("/images/students/weapon/b.png", one.at("/weapon/imageUrl").stringValue(), "other kinds stay")

        dsl.execute("update detail_pictures set taken_down = true where kind = 'gift'")
        assertTrue(getJson("/api/v1/students/$ID").at("/favoriteGifts/0/iconUrl").isNull, "a taken-down row")

        takeDown("items/")
        val items = getJson("/api/v1/students/$ID")
        assertTrue(items.at("/gear/iconUrl").isNull && items.at("/equipment/0/tiers/1/iconUrl").isNull)
        assertEquals("/images/ui/school/a.png", items.get("schoolEmblemUrl").stringValue())

        takeDown("")
        assertTrue(getJson("/api/v1/students/$ID").get("schoolEmblemUrl").isNull, "'' covers every picture")
    }

    @Test
    fun `a student without a stored detail has empty blocks`() {
        dsl
            .update(STUDENTS)
            .setNull(STUDENTS.DETAIL)
            .setNull(STUDENTS.SCHOOL)
            .setNull(STUDENTS.FAVOR_ALTS)
            .where(STUDENTS.ID.eq(91003))
            .execute()
        val one = getJson("/api/v1/students/91003")
        listOf("profile", "stats", "weapon", "gear", "schoolEmblemUrl").forEach {
            assertTrue(one.get(it).isNull, "$it: ${one.get(it)}")
        }
        listOf("alts", "equipment", "skills", "favoriteGifts").forEach {
            assertTrue(one.get(it).isEmpty, "$it: ${one.get(it)}")
        }
    }

    // -----------------------------------------------------------------------------------------

    /** The SQL of every statement jOOQ runs during [block]. */
    private fun statementsOf(block: () -> Unit): List<String> {
        val configuration = dsl.configuration()
        val before = configuration.executeListenerProviders()
        val sql = CopyOnWriteArrayList<String>()
        val listener =
            object : ExecuteListener {
                override fun executeStart(ctx: ExecuteContext) {
                    ctx.sql()?.let(sql::add)
                }
            }
        configuration.set(*before, DefaultExecuteListenerProvider(listener))
        try {
            block()
        } finally {
            configuration.set(*before)
        }
        return sql
    }

    private fun picture(
        kind: String,
        code: String,
        key: String,
    ) {
        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, source_url, copied_from, created_at, updated_at) " +
                "values (?, ?, ?, 'upload', 'upload', now(), now())",
            kind,
            code,
            key,
        )
    }

    private fun takeDown(scope: String) {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', ?, 'test', now())",
            scope,
        )
    }

    private fun getJson(url: String): JsonNode {
        val body =
            mockMvc
                .get(url)
                .andExpect {
                    status { isOk() }
                    content { contentTypeCompatibleWith(MediaType.APPLICATION_JSON) }
                }.andReturn()
                .response
                .getContentAsString(Charsets.UTF_8)
        return BaseDataJson.mapper.readTree(body)
    }

    private companion object {
        const val ID = 91002

        val DETAIL =
            StudentDetail(
                stats =
                    StudentStats(
                        maxHp1 = 100,
                        maxHp100 = 1000,
                        attack1 = 120,
                        attack100 = 1200,
                        defense1 = 10,
                        defense100 = 100,
                        heal1 = 50,
                        heal100 = 500,
                        accuracy = 700,
                        dodge = 200,
                        critical = 150,
                        criticalDamage = 20000,
                        stability = 2000,
                        range = 750,
                        regenCost = 700,
                        ammoCount = 10,
                        ammoCost = 1,
                        defensePenetration1 = 0,
                        defensePenetration100 = 0,
                        bondStatTypes = listOf("AttackPower_Base"),
                        bondStatValues = listOf(listOf(1, 2)),
                    ),
                weapon =
                    StudentWeapon(
                        imageCode = "Weapon_Made_Up",
                        adaptationTerrain = Terrain.INDOOR,
                        adaptationValue = 1,
                        attack1 = 50,
                        attack100 = 500,
                        maxHp1 = 10,
                        maxHp100 = 100,
                        heal1 = null,
                        heal100 = null,
                        levelUpType = "Standard",
                    ),
                gear =
                    StudentGear(
                        releasedJp = true,
                        releasedGlobal = false,
                        statTypes = listOf("MaxHP_Base"),
                        statValues = listOf(listOf(100, 200)),
                        bondRanks = listOf(15, 20),
                    ),
                skills =
                    listOf(
                        StudentSkill(SkillKind.EX, listOf(3, 3, 4), 800, "Skill_Ex_Made_Up"),
                        StudentSkill(SkillKind.NORMAL, emptyList(), null, "Skill_Normal_Made_Up"),
                        StudentSkill(SkillKind.ENHANCED_PLUS, emptyList(), null, "Skill_Missing"),
                    ),
                equipment =
                    listOf(
                        EquipmentSlot(
                            "Hat",
                            listOf(
                                EquipmentTier(1, 10, listOf("AttackPower_Coefficient"), listOf(listOf(1, 2))),
                                EquipmentTier(2, 20, listOf("AttackPower_Coefficient"), listOf(listOf(3, 4))),
                            ),
                        ),
                    ),
                profile =
                    StudentProfile(
                        schoolYear = "3학년",
                        age = "17세",
                        height = "150cm",
                        birthday = "1월 1일",
                        voiceActor = "성우",
                        designer = "디자이너",
                        illustrator = "일러스트",
                    ),
                favoriteGifts = listOf(FavoriteGift(5001, GiftGrade.BEST), FavoriteGift(5002, GiftGrade.LIKE)),
                text =
                    StudentDetailText(
                        skills =
                            listOf(
                                SkillText(SkillKind.EX, "EX 스킬", "설명 <?1>", listOf(listOf("10%", "20%"))),
                                SkillText(SkillKind.NORMAL, "일반", "일반 설명", emptyList()),
                            ),
                        weapon = WeaponText("무기", "무기 설명"),
                        profile = ProfileText("소개", "취미"),
                        equipment = listOf(EquipmentName("Hat", 1, "모자1"), EquipmentName("Hat", 2, "모자2")),
                        gear = GearText("애용품"),
                        gifts = listOf(GiftName(5001, "선물1"), GiftName(5002, "선물2")),
                    ),
                clubName = "가짜동아리",
            )
    }
}
