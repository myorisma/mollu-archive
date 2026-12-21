package mollu.archive.basedata

import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.JSON
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.postgresql.util.PSQLException
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The columns, the picture table and the widened flag check of V57 (Step 12 plan A4.3, A7, A8),
 * against the made-up students of the test import. It goes through the generated jOOQ code, so a
 * migration the generator cannot read fails the build here.
 */
class StudentDetailSchemaTest : BaseDataDbTest() {
    private var studentId = 0

    @BeforeEach
    fun students() {
        dsl.execute("truncate table detail_pictures")
        runImport()
        studentId = dsl.fetchValue("select min(id) from students") as Int
    }

    /** The database refuses [sql] with a check violation (SQLSTATE 23514), naming [constraint]. */
    private fun refused(
        constraint: String,
        sql: String,
    ) {
        val error = assertThrows<RuntimeException>(sql) { dsl.execute(sql) }
        val cause =
            generateSequence<Throwable>(error) { it.cause }
                .filterIsInstance<PSQLException>()
                .firstOrNull()
        assertEquals("23514", cause?.sqlState, sql)
        assertEquals(constraint, cause?.serverErrorMessage?.constraint, sql)
    }

    @Test
    fun `the detail columns start empty and take what the import will write`() {
        assertTrue(dsl.fetchValues("select detail from students").all { it == null })

        dsl
            .update(STUDENTS)
            .set(STUDENTS.SCHOOL, "Abydos")
            .set(STUDENTS.CLUB, "Countermeasure")
            .set(STUDENTS.WEAPON_TYPE, "SG")
            .set(STUDENTS.STREET_ADAPTATION, 0.toShort())
            .set(STUDENTS.OUTDOOR_ADAPTATION, 5.toShort())
            .set(STUDENTS.INDOOR_ADAPTATION, 3.toShort())
            .set(STUDENTS.FAVOR_ALTS, arrayOf<Int?>(10098, 10099))
            .set(STUDENTS.DETAIL, JSON.valueOf("""{"skills": null}"""))
            .where(STUDENTS.ID.eq(studentId))
            .execute()

        val row = dsl.selectFrom(STUDENTS).where(STUDENTS.ID.eq(studentId)).fetchSingle()
        assertEquals(listOf<Int?>(10098, 10099), row.favorAlts?.toList())
        assertEquals(5.toShort(), row.outdoorAdaptation)
    }

    @Test
    fun `a terrain aptitude is from 0 to 5`() {
        refused("students_adaptation_check", "update students set street_adaptation = 6 where id = $studentId")
        refused("students_adaptation_check", "update students set outdoor_adaptation = -1 where id = $studentId")
        refused("students_adaptation_check", "update students set indoor_adaptation = 6 where id = $studentId")
    }

    @Test
    fun `a detail picture's key lives under its kind's prefix`() {
        val insert = "insert into detail_pictures (kind, code, storage_key, created_at, updated_at) values "
        dsl.execute(insert + "('skill', 'SkillIcon_Made_Up', 'students/skill-icon/x-0123.png', now(), now())")
        dsl.execute(insert + "('gift', '5001', null, now(), now())")

        refused("detail_pictures_key_check", insert + "('weapon', 'w', 'students/skill-icon/w.png', now(), now())")
        refused("detail_pictures_kind_check", insert + "('voice', 'v', null, now(), now())")
        refused("detail_pictures_code_check", insert + "('gear', '', null, now(), now())")
    }

    @Test
    fun `the flag check takes game_text_hidden with a text kind as scope, and still refuses an unknown flag`() {
        val insert = "insert into operation_flags (flag, scope, note, set_at) values "
        listOf("skills", "weapon", "profile", "equipment", "gear", "gifts").forEach { kind ->
            dsl.execute(insert + "('game_text_hidden', '$kind', 'test', now())")
        }
        dsl.execute(insert + "('official_lines_hidden', '', 'test', now())")
        dsl.execute(insert + "('assets_taken_down', 'students/weapon/', 'test', now())")

        refused("operation_flags_flag_check", insert + "('game_text_shown', 'skills', 'test', now())")
        refused("operation_flags_scope_check", insert + "('game_text_hidden', 'students/', 'test', now())")
        refused("operation_flags_scope_check", insert + "('game_text_hidden', '', 'test', now())")
        refused("operation_flags_scope_check", insert + "('assets_taken_down', 'skills', 'test', now())")
    }
}
