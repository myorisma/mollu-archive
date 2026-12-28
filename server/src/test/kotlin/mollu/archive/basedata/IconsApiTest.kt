package mollu.archive.basedata

import org.hamcrest.Matchers
import org.jooq.Record
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get

/**
 * `GET /api/v1/icons` (step 11d, spec 7): the address of every UI picture with the local store,
 * null for one not copied yet, taken down by its row, or under a prefix the takedown flag covers.
 */
@AutoConfigureMockMvc
class IconsApiTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    /** The `ui_icons` rows as they were, put back after each test: other test classes read the seeded rows. */
    private var saved: List<Record> = emptyList()

    @AfterEach
    fun restore() {
        dsl.execute("truncate table detail_pictures")
        saved.forEach {
            dsl.execute(
                "update ui_icons set storage_key = ?, taken_down = ? where kind = ? and code = ?",
                it.get("storage_key"),
                it.get("taken_down"),
                it.get("kind"),
                it.get("code"),
            )
        }
    }

    @BeforeEach
    fun keys() {
        saved = dsl.fetch("select kind, code, storage_key, taken_down from ui_icons").toList()
        dsl.execute(
            "update ui_icons set storage_key = 'ui/' || kind || '/' || code || '-0123456789ab.png', taken_down = false",
        )
    }

    @Test
    fun `every picture has its address`() {
        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.terrain.street") { value("/images/ui/terrain/street-0123456789ab.png") }
            jsonPath("$.terrain.outdoor") { value("/images/ui/terrain/outdoor-0123456789ab.png") }
            jsonPath("$.terrain.indoor") { value("/images/ui/terrain/indoor-0123456789ab.png") }
            jsonPath("$.type.attack") { value("/images/ui/type/attack-0123456789ab.png") }
            jsonPath("$.type.defense") { value("/images/ui/type/defense-0123456789ab.png") }
            jsonPath("$.role.striker") { value("/images/ui/class/striker-0123456789ab.png") }
            jsonPath("$.role.special") { value("/images/ui/class/special-0123456789ab.png") }
            jsonPath("$.spec.star") { value("/images/ui/sprite/card-star-0123456789ab.png") }
            jsonPath("$.spec.weaponStar") { value("/images/ui/sprite/card-weapon-star-0123456789ab.png") }
            jsonPath("$.tacticRole.dealer") { value("/images/ui/sprite/role-dealer-0123456789ab.png") }
            jsonPath("$.tacticRole.tanker") { value("/images/ui/sprite/role-tanker-0123456789ab.png") }
            jsonPath("$.tacticRole.healer") { value("/images/ui/sprite/role-healer-0123456789ab.png") }
            jsonPath("$.tacticRole.supporter") { value("/images/ui/sprite/role-supporter-0123456789ab.png") }
            jsonPath("$.tacticRole.vehicle") { value("/images/ui/sprite/role-vehicle-0123456789ab.png") }
            jsonPath("$.card.roleTab") { value("/images/ui/sprite/card-role-tab-0123456789ab.png") }
            jsonPath("$.card.assist") { value("/images/ui/sprite/card-assist-0123456789ab.png") }
            jsonPath("$.card.digits") { value("/images/ui/sprite/card-digits-0123456789ab.png") }
            jsonPath("$.card.ground") { value("/images/ui/sprite/card-ground-0123456789ab.png") }
            jsonPath("$.common.undo") { value("/images/ui/sprite/undo-0123456789ab.png") }
            jsonPath("$.common.heart") { value("/images/ui/sprite/heart-0123456789ab.png") }
            jsonPath("$.block.manualControl") { value("/images/ui/sprite/manual-control-0123456789ab.png") }
            jsonPath("$.button.subPattern") { value("/images/ui/sprite/btn-sub-pattern-0123456789ab.png") }
            jsonPath("$.button.okPattern") { value("/images/ui/sprite/btn-ok-pattern-0123456789ab.png") }
            jsonPath("$.button.finalPattern") { value("/images/ui/sprite/btn-fin-pattern-0123456789ab.png") }
            jsonPath("$.button.dangerPattern") { value("/images/ui/sprite/btn-red-pattern-0123456789ab.png") }
        }
    }

    @Test
    fun `the red button pattern is a sprite of its own, taken down alone`() {
        dsl.execute("update ui_icons set taken_down = true where kind = 'sprite' and code = 'btn-red-pattern'")

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.button.dangerPattern") { value(null as Any?) }
            jsonPath("$.button.finalPattern") { value("/images/ui/sprite/btn-fin-pattern-0123456789ab.png") }
        }
    }

    @Test
    fun `the blue and yellow button patterns are sprites of their own, taken down alone`() {
        dsl.execute("update ui_icons set taken_down = true where kind = 'sprite' and code = 'btn-ok-pattern'")

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.button.okPattern") { value(null as Any?) }
            jsonPath("$.button.finalPattern") { value("/images/ui/sprite/btn-fin-pattern-0123456789ab.png") }
            jsonPath("$.button.subPattern") { value("/images/ui/sprite/btn-sub-pattern-0123456789ab.png") }
        }
    }

    @Test
    fun `the like heart is a sprite of its own, null until filled and when taken down`() {
        dsl.execute("update ui_icons set taken_down = true where kind = 'sprite' and code = 'heart'")

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.common.heart") { value(null as Any?) }
            jsonPath("$.common.undo") { value("/images/ui/sprite/undo-0123456789ab.png") }
        }
        dsl.execute(
            "update ui_icons set taken_down = false, storage_key = null where kind = 'sprite' and code = 'heart'",
        )
        mockMvc.get("/api/v1/icons").andExpect { jsonPath("$.common.heart") { value(null as Any?) } }
    }

    @Test
    fun `the manual-control hand is a sprite of its own, null until filled and when taken down`() {
        dsl.execute("update ui_icons set taken_down = true where kind = 'sprite' and code = 'manual-control'")

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.block.manualControl") { value(null as Any?) }
            jsonPath("$.common.heart") { value("/images/ui/sprite/heart-0123456789ab.png") }
        }
        dsl.execute(
            "update ui_icons set taken_down = false, storage_key = null where kind = 'sprite' and code = 'manual-control'",
        )
        mockMvc.get("/api/v1/icons").andExpect { jsonPath("$.block.manualControl") { value(null as Any?) } }
    }

    @Test
    fun `the white secondary button's pattern is a sprite of its own, taken down alone`() {
        dsl.execute("update ui_icons set taken_down = true where kind = 'sprite' and code = 'btn-sub-pattern'")

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.button.subPattern") { value(null as Any?) }
            jsonPath("$.card.ground") { value("/images/ui/sprite/card-ground-0123456789ab.png") }
        }
        dsl.execute("update ui_icons set taken_down = false, storage_key = null where code = 'btn-sub-pattern'")
        mockMvc.get("/api/v1/icons").andExpect { jsonPath("$.button.subPattern") { value(null as Any?) } }
    }

    @Test
    fun `the sprites are null until uploaded and filled, one by one`() {
        dsl.execute("update ui_icons set storage_key = null where kind = 'sprite' and code <> 'card-assist'")

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.spec.star") { value(null as Any?) }
            jsonPath("$.spec.weaponStar") { value(null as Any?) }
            jsonPath("$.tacticRole.dealer") { value(null as Any?) }
            jsonPath("$.tacticRole.vehicle") { value(null as Any?) }
            jsonPath("$.card.roleTab") { value(null as Any?) }
            jsonPath("$.card.digits") { value(null as Any?) }
            jsonPath("$.card.ground") { value(null as Any?) }
            jsonPath("$.card.assist") { value("/images/ui/sprite/card-assist-0123456789ab.png") }
            jsonPath("$.common.undo") { value(null as Any?) }
            jsonPath("$.terrain.street") { value("/images/ui/terrain/street-0123456789ab.png") }
        }
    }

    @Test
    fun `the card ground is a sprite of its own, taken down alone`() {
        dsl.execute("update ui_icons set taken_down = true where kind = 'sprite' and code = 'card-ground'")

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.card.ground") { value(null as Any?) }
            jsonPath("$.card.roleTab") { value("/images/ui/sprite/card-role-tab-0123456789ab.png") }
            jsonPath("$.card.assist") { value("/images/ui/sprite/card-assist-0123456789ab.png") }
        }
    }

    @Test
    fun `the coming-soon clip and its poster have their own slots, null until filled and under a takedown`() {
        dsl.execute("update ui_icons set storage_key = null where kind = 'coming-soon' and code = 'soon-poster'")

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.comingSoon.video") { value("/images/ui/coming-soon/soon-video-0123456789ab.png") }
            jsonPath("$.comingSoon.poster") { value(null as Any?) }
        }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'ui/coming-soon/', 'test', now())",
        )
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.comingSoon.video") { value(null as Any?) }
            jsonPath("$.common.heart") { value("/images/ui/sprite/heart-0123456789ab.png") }
        }
    }

    /**
     * Spec 11.1 "Exception: the 스택 help picture": four fixed keys under ui/stack-help/, with no row;
     * a missing file is the screen's fallback. Null under a takedown flag on the prefix.
     */
    @Test
    fun `the stack help pictures have fixed addresses, null under a takedown`() {
        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.stackHelp.normal") { value("/images/ui/stack-help/normal.png") }
            jsonPath("$.stackHelp.limited") { value("/images/ui/stack-help/limited.png") }
            jsonPath("$.stackHelp.normalNarrow") { value("/images/ui/stack-help/normal-narrow.png") }
            jsonPath("$.stackHelp.limitedNarrow") { value("/images/ui/stack-help/limited-narrow.png") }
        }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'ui/stack-help/', 'test', now())",
        )
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.stackHelp.normal") { value(null as Any?) }
            jsonPath("$.stackHelp.limitedNarrow") { value(null as Any?) }
            jsonPath("$.common.heart") { value("/images/ui/sprite/heart-0123456789ab.png") }
        }
    }

    /**
     * Design standard 55: the 미래시 pickup zone's "Pick Up!" tab and the "New" sticker, and 103: the
     * 초회 mark, under ui/gacha/: from 2026-12-28 the 「초회!」 lettering (code first-word), not the clock.
     */
    @Test
    fun `the gacha pictures have their own slots, null until filled and under a takedown`() {
        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.gacha.pickup") { value("/images/ui/gacha/pickup-0123456789ab.png") }
            jsonPath("$.gacha.new") { value("/images/ui/gacha/new-0123456789ab.png") }
            jsonPath("$.gacha.first") { value("/images/ui/gacha/first-word-0123456789ab.png") }
        }

        dsl.execute("update ui_icons set storage_key = null where kind = 'gacha' and code = 'new'")
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.gacha.new") { value(null as Any?) }
        }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'ui/gacha/', 'test', now())",
        )
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.gacha.pickup") { value(null as Any?) }
            jsonPath("$.gacha.first") { value(null as Any?) }
            jsonPath("$.common.heart") { value("/images/ui/sprite/heart-0123456789ab.png") }
        }
    }

    /** Design standard 68.17: the six terrain aptitude faces, under ui/icons/terrain-aptitude/. */
    @Test
    fun `the terrain aptitude faces have their own slots, null until filled and under a takedown`() {
        dsl.execute(
            "update ui_icons set storage_key = 'ui/icons/terrain-aptitude/' || code || '-0123456789ab.png' " +
                "where kind = 'terrain-aptitude'",
        )
        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            for (code in listOf("d", "c", "b", "a", "s", "ss")) {
                jsonPath(
                    "$.terrainAptitude.$code",
                ) { value("/images/ui/icons/terrain-aptitude/$code-0123456789ab.png") }
            }
        }

        dsl.execute("update ui_icons set storage_key = null where kind = 'terrain-aptitude' and code = 'c'")
        dsl.execute("update ui_icons set taken_down = true where kind = 'terrain-aptitude' and code = 'ss'")
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.terrainAptitude.d") { value("/images/ui/icons/terrain-aptitude/d-0123456789ab.png") }
            jsonPath("$.terrainAptitude.c") { value(null as Any?) }
            jsonPath("$.terrainAptitude.ss") { value(null as Any?) }
        }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'ui/icons/terrain-aptitude/', 'test', now())",
        )
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.terrainAptitude.d") { value(null as Any?) }
            jsonPath("$.terrainAptitude.a") { value(null as Any?) }
            jsonPath("$.terrain.street") { value("/images/ui/terrain/street-0123456789ab.png") }
        }
    }

    /** Design standard 68.8: the three gift-grade faces, under ui/gift-grade/. */
    @Test
    fun `the gift-grade faces have their own slots, null until filled and under a takedown`() {
        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.giftGrade.best") { value("/images/ui/gift-grade/best-0123456789ab.png") }
            jsonPath("$.giftGrade.love") { value("/images/ui/gift-grade/love-0123456789ab.png") }
            jsonPath("$.giftGrade.like") { value("/images/ui/gift-grade/like-0123456789ab.png") }
        }

        dsl.execute("update ui_icons set storage_key = null where kind = 'gift-grade' and code = 'love'")
        dsl.execute("update ui_icons set taken_down = true where kind = 'gift-grade' and code = 'like'")
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.giftGrade.best") { value("/images/ui/gift-grade/best-0123456789ab.png") }
            jsonPath("$.giftGrade.love") { value(null as Any?) }
            jsonPath("$.giftGrade.like") { value(null as Any?) }
        }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values " +
                "('assets_taken_down', 'ui/gift-grade/', 'test', now())",
        )
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.giftGrade.best") { value(null as Any?) }
            jsonPath("$.giftGrade.love") { value(null as Any?) }
            jsonPath("$.giftGrade.like") { value(null as Any?) }
            jsonPath("$.gacha.pickup") { value("/images/ui/gacha/pickup-0123456789ab.png") }
        }
    }

    @Test
    fun `the start skill pictures have their places, empty for now`() {
        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.startSkill.button") { value(null as Any?) }
            jsonPath("$.startSkill.frameHand") { value(null as Any?) }
            jsonPath("$.startSkill.frameNext") { value(null as Any?) }
        }
    }

    @Test
    fun `no key, a taken down row and a taken down prefix give null`() {
        dsl.execute("update ui_icons set storage_key = null where code = 'street'")
        dsl.execute("update ui_icons set taken_down = true where code = 'attack'")
        dsl.execute("update ui_icons set taken_down = true where code = 'undo'")
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'ui/class/', 'test', now())",
        )

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.terrain.street") { value(null as Any?) }
            jsonPath("$.terrain.outdoor") { value("/images/ui/terrain/outdoor-0123456789ab.png") }
            jsonPath("$.type.attack") { value(null as Any?) }
            jsonPath("$.type.defense") { value("/images/ui/type/defense-0123456789ab.png") }
            jsonPath("$.role.striker") { value(null as Any?) }
            jsonPath("$.role.special") { value(null as Any?) }
            jsonPath("$.common.undo") { value(null as Any?) }
            jsonPath("$.card.assist") { value("/images/ui/sprite/card-assist-0123456789ab.png") }
        }

        // A takedown of the whole sprite prefix empties every sprite slot.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'ui/sprite/', 'test', now())",
        )
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.card.assist") { value(null as Any?) }
            jsonPath("$.card.ground") { value(null as Any?) }
            jsonPath("$.spec.star") { value(null as Any?) }
            jsonPath("$.tacticRole.healer") { value(null as Any?) }
            jsonPath("$.common.heart") { value(null as Any?) }
            jsonPath("$.block.manualControl") { value(null as Any?) }
            jsonPath("$.terrain.outdoor") { value("/images/ui/terrain/outdoor-0123456789ab.png") }
        }
    }

    @Test
    fun `school emblems come by school code, null without a shown picture`() {
        dsl.execute("truncate table detail_pictures")
        runImport()
        dsl.execute("update students set school = 'MadeUpA' where id = 91001")
        dsl.execute("update students set school = 'MadeUpB' where id = 91003")
        val insert =
            "insert into detail_pictures (kind, code, storage_key, source_url, copied_from, created_at, updated_at) " +
                "values ('school', ?, ?, 'upload', 'upload', now(), now())"
        dsl.execute(insert, "MadeUpA", "ui/school/a.png")
        dsl.execute(insert, "MadeUpC", "ui/school/c.png")

        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.school.MadeUpA") { value("/images/ui/school/a.png") }
            jsonPath("$.school.MadeUpC") { value("/images/ui/school/c.png") }
            // A school with no picture is listed with null.
            jsonPath("$.school.MadeUpB") { value(null as Any?) }
            jsonPath("$.school") { value(Matchers.hasKey("MadeUpB")) }
        }

        dsl.execute("update detail_pictures set taken_down = true where code = 'MadeUpA'")
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.school.MadeUpA") { value(null as Any?) }
            jsonPath("$.school.MadeUpC") { value("/images/ui/school/c.png") }
        }

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'ui/school/', 'test', now())",
        )
        mockMvc.get("/api/v1/icons").andExpect {
            jsonPath("$.school.MadeUpC") { value(null as Any?) }
        }
    }
}
