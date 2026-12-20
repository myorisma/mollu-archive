package mollu.archive.basedata

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.postgresql.util.PSQLException
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The columns and checks of V20 and V27 (the My tactics card's boss pictures and their scales) and
 * V21 (the white secondary button's sprite row), against the made-up bosses of the test import.
 */
class BossArtSchemaTest : BaseDataDbTest() {
    @BeforeEach
    fun bosses() {
        runImport()
    }

    /** The database refuses [sql] with an integrity violation (SQLSTATE class 23). */
    private fun refused(sql: String) {
        val error = assertThrows<RuntimeException>(sql) { dsl.execute(sql) }
        val state =
            generateSequence<Throwable>(error) { it.cause }
                .filterIsInstance<PSQLException>()
                .firstOrNull()
                ?.sqlState
        assertTrue(state?.startsWith("23") == true, "$sql: $state")
    }

    @Test
    fun `a face point is both numbers or neither, each from 0 to 100`() {
        dsl.execute(
            "update bosses set banner_face_x = 0, banner_face_y = 100, insane_face_x = null, insane_face_y = null, " +
                "insane_scale = null",
        )
        refused("update bosses set banner_face_x = 10, banner_face_y = null where key = 'alpha'")
        refused("update bosses set insane_face_x = null, insane_face_y = 10 where key = 'alpha'")
        refused("update bosses set banner_face_x = 101, banner_face_y = 50 where key = 'alpha'")
        refused("update bosses set insane_face_x = 50, insane_face_y = -1 where key = 'alpha'")
    }

    @Test
    fun `a picture's scale is from 0_5 to 1_5, and only with its face point`() {
        dsl.execute(
            "update bosses set banner_face_x = 10, banner_face_y = 20, banner_scale = 0.5, " +
                "insane_face_x = 30, insane_face_y = 40, insane_scale = 1.5 where key = 'alpha'",
        )
        dsl.execute("update bosses set banner_scale = null where key = 'alpha'")
        refused("update bosses set banner_scale = 0.49 where key = 'alpha'")
        refused("update bosses set insane_scale = 1.51 where key = 'alpha'")
        refused("update bosses set banner_face_x = null, banner_face_y = null, banner_scale = 1 where key = 'alpha'")
        refused("update bosses set insane_face_x = null, insane_face_y = null where key = 'alpha'")
    }

    @Test
    fun `the Insane key lives under its prefix, and a new boss starts without the picture`() {
        dsl.execute("update bosses set insane_key = 'bosses/banner-insane/alpha-0123456789ab.png' where key = 'alpha'")
        refused("update bosses set insane_key = 'bosses/banner/alpha-0123456789ab.png' where key = 'alpha'")
        assertEquals(
            listOf(false),
            dsl.fetchValues("select distinct insane_taken_down from bosses"),
        )
    }

    @Test
    fun `a lobby background row is one per boss and terrain, its key in that boss's folder`() {
        dsl.execute(
            "insert into boss_lobby_backgrounds (boss_key, terrain, storage_key) " +
                "values ('alpha', 'street', 'bosses/lobby-bg/alpha/street-0123456789ab.png')",
        )
        dsl.execute(
            "insert into boss_lobby_backgrounds (boss_key, terrain, taken_down) values ('alpha', 'indoor', true)",
        )
        refused("insert into boss_lobby_backgrounds (boss_key, terrain) values ('alpha', 'street')")
        refused("insert into boss_lobby_backgrounds (boss_key, terrain) values ('alpha', 'sky')")
        refused("insert into boss_lobby_backgrounds (boss_key, terrain) values ('zulu', 'street')")
        refused(
            "insert into boss_lobby_backgrounds (boss_key, terrain, storage_key) " +
                "values ('bravo', 'street', 'bosses/lobby-bg/alpha/street-0123456789ab.png')",
        )
        refused(
            "insert into boss_lobby_backgrounds (boss_key, terrain, storage_key) " +
                "values ('bravo', 'outdoor', 'bosses/lobby-bg/bravo/street-0123456789ab.png')",
        )
    }

    @Test
    fun `the white secondary button's pattern is a sprite row, and no other code is`() {
        assertEquals(
            listOf<Any?>(null),
            dsl.fetchValues("select storage_key from ui_icons where kind = 'sprite' and code = 'btn-sub-pattern'"),
        )
        refused("insert into ui_icons (kind, code, source_url) values ('sprite', 'btn-main-pattern', null)")
    }

    @Test
    fun `the blue and yellow button patterns are sprite rows without a key`() {
        assertEquals(
            listOf<Any?>(null, null),
            dsl.fetchValues(
                "select storage_key from ui_icons where kind = 'sprite' " +
                    "and code in ('btn-fin-pattern', 'btn-ok-pattern') order by code",
            ),
        )
        refused("insert into ui_icons (kind, code, source_url) values ('sprite', 'btn-x-pattern', null)")
    }

    @Test
    fun `the red button pattern is a sprite row without a key`() {
        assertEquals(
            listOf<Any?>(null),
            dsl.fetchValues("select storage_key from ui_icons where kind = 'sprite' and code = 'btn-red-pattern'"),
        )
    }

    @Test
    fun `the like heart is a sprite row without a key`() {
        assertEquals(
            listOf<Any?>(null),
            dsl.fetchValues("select storage_key from ui_icons where kind = 'sprite' and code = 'heart'"),
        )
        refused("insert into ui_icons (kind, code, source_url) values ('sprite', 'hearts', null)")
    }

    @Test
    fun `the manual-control hand is a sprite row without a key`() {
        assertEquals(
            listOf<Any?>(null),
            dsl.fetchValues("select storage_key from ui_icons where kind = 'sprite' and code = 'manual-control'"),
        )
        refused("insert into ui_icons (kind, code, source_url) values ('sprite', 'manual-controls', null)")
    }
}
