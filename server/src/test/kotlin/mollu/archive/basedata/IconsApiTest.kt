package mollu.archive.basedata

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

    @BeforeEach
    fun keys() {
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
        }
    }

    @Test
    fun `the member card and start skill pictures have their places, empty for now`() {
        mockMvc.get("/api/v1/icons").andExpect {
            status { isOk() }
            jsonPath("$.spec.star") { value(null as Any?) }
            jsonPath("$.spec.weaponStar") { value(null as Any?) }
            jsonPath("$.startSkill.button") { value(null as Any?) }
            jsonPath("$.startSkill.frameHand") { value(null as Any?) }
            jsonPath("$.startSkill.frameNext") { value(null as Any?) }
        }
    }

    @Test
    fun `no key, a taken down row and a taken down prefix give null`() {
        dsl.execute("update ui_icons set storage_key = null where code = 'street'")
        dsl.execute("update ui_icons set taken_down = true where code = 'attack'")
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
        }
    }
}
