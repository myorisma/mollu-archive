package mollu.archive.basedata

import mollu.archive.jooq.tables.references.STUDENT_EX_TAGS
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import tools.jackson.databind.json.JsonMapper
import java.nio.file.Path
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.io.path.writeText
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * EX step tags (spec 6.2 "EX 단계 태그"): the table's checks (V15), the seeds from SchaleDB, the
 * rules of the tag file and `GET /students`. In the made-up files student 91003 has two extra EX
 * skills (`fake_91003Ex02`, `fake_91003Ex03`) and one extra skill of another type; the variant
 * `students-changed.min.json` has none.
 */
@AutoConfigureMockMvc
class ExTagImportTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    @TempDir
    lateinit var folder: Path

    private val json = JsonMapper.builder().build()

    private val at: OffsetDateTime = OffsetDateTime.of(2026, 1, 1, 0, 0, 0, 0, ZoneOffset.UTC)

    private val student = 91003
    private val seed2 = "fake_91003Ex02"
    private val seed3 = "fake_91003Ex03"

    /** What a test compares: every column the import sets but the ID and the times. */
    private data class Tag(
        val studentId: Int,
        val name: String,
        val mark: String,
        val number: Int?,
        val modeState: String?,
        val order: Int,
        val enabled: Boolean,
        val seedId: String?,
        val fileKey: String?,
    )

    private fun blank(
        n: Int,
        seedId: String,
    ) = Tag(student, "추가 $n", "other", null, null, n, true, seedId, null)

    // ---- the table ----

    @Test
    fun `the table refuses a mode tag without a state, a state elsewhere and numbers outside 1 to 9`() {
        runImport()
        refused("student_ex_tags_mode_check") { insert(student, "mode", null, null) }
        refused("student_ex_tags_mode_check") { insert(student, "charge", null, "on") }
        refused("student_ex_tags_mode_number_check") { insert(student, "mode", 1, "on") }
        refused("student_ex_tags_number_check") { insert(student, "charge", 0, null) }
        refused("student_ex_tags_number_check") { insert(student, "charge", 10, null) }
        refused("student_ex_tags_mode_state_check") { insert(student, "mode", null, "ON") }
        refused("student_ex_tags_mark_check") { insert(student, "hit", null, null) }
        refused("student_ex_tags_target_count_check") {
            dsl
                .update(STUDENT_EX_TAGS)
                .set(STUDENT_EX_TAGS.TARGET_COUNT, 3.toShort())
                .where(STUDENT_EX_TAGS.SEED_ID.eq(seed2))
                .execute()
        }
        insert(student, "mode", null, "off")
        insert(student, "charge", 9, null)
        insert(student, "charge", 1, null)
    }

    @Test
    fun `one student has a seed once, and a file key is used once`() {
        runImport()
        refused("student_ex_tags_seed_unique") { insert(student, "other", null, null, seedId = seed2) }
        insert(student, "other", null, null, fileKey = "a")
        refused("student_ex_tags_file_key_unique") { insert(91001, "other", null, null, fileKey = "a") }
        // Another student may have the same seed.
        insert(91001, "other", null, null, seedId = seed2)
    }

    // ---- seeds ----

    @Test
    fun `the extra EX skills become blank tags once, and a second run adds none`() {
        val first = runImport()

        assertEquals(listOf(blank(1, seed2), blank(2, seed3)), tags())
        assertEquals(ExTagCounts(seeded = 2), first.details!!.exTags)

        val second = runImport()

        assertEquals(listOf(blank(1, seed2), blank(2, seed3)), tags())
        assertEquals(ExTagCounts(), second.details!!.exTags)
    }

    @Test
    fun `a tag an admin changed stays as it is, and a new seed goes after the student's tags`() {
        runImport()
        dsl
            .update(STUDENT_EX_TAGS)
            .set(STUDENT_EX_TAGS.NAME, "시동")
            .set(STUDENT_EX_TAGS.MARK, "start")
            .set(STUDENT_EX_TAGS.DISPLAY_ORDER, 5)
            .where(STUDENT_EX_TAGS.SEED_ID.eq(seed2))
            .execute()
        dsl.deleteFrom(STUDENT_EX_TAGS).where(STUDENT_EX_TAGS.SEED_ID.eq(seed3)).execute()

        runImport()

        assertEquals(
            listOf(Tag(student, "시동", "start", null, null, 5, true, seed2, null), blank(6, seed3)),
            tags(),
        )
    }

    @Test
    fun `a tag whose seed is gone from the source stays`() {
        runImport()

        runImport(variant(students = "students-changed.min.json"))

        assertEquals(listOf(blank(1, seed2), blank(2, seed3)), tags())
    }

    // ---- the file ----

    @Test
    fun `rule 2 fills the seeded blank tag, rule 3 adds the others, rule 1 applies an entry once`() {
        val entries =
            listOf(
                """{"key": "t-start", "studentId": $student, "seedId": null, "name": "시동", "mark": "start", "order": 1}""",
                """{"key": "t-hit-1", "studentId": $student, "seedId": "$seed2", "name": "1타", "mark": "strike",
                   "number": 1, "order": 2}""",
                """{"key": "t-mode", "studentId": $student, "seedId": "elsewhere", "name": "모드 해제",
                   "mark": "mode", "modeState": "off", "order": 4, "enabled": false}""",
            )

        val first = runWith(entries)

        val start = Tag(student, "시동", "start", null, null, 1, true, null, "t-start")
        val hit = Tag(student, "1타", "strike", 1, null, 2, true, seed2, "t-hit-1")
        val mode = Tag(student, "모드 해제", "mode", null, "off", 4, false, "elsewhere", "t-mode")
        assertEquals(setOf(hit, blank(2, seed3), start, mode), tags().toSet())
        assertEquals(4, tags().size, "no \"추가 1\" beside the filled tag")
        assertEquals(ExTagCounts(seeded = 2, added = 2, filled = 1), first.details!!.exTags)

        // An admin renames the filled tag and switches on the new one: the next runs keep both.
        dsl
            .update(
                STUDENT_EX_TAGS,
            ).set(STUDENT_EX_TAGS.NAME, "첫 타")
            .where(STUDENT_EX_TAGS.FILE_KEY.eq("t-hit-1"))
            .execute()
        dsl
            .update(
                STUDENT_EX_TAGS,
            ).set(STUDENT_EX_TAGS.ENABLED, true)
            .where(STUDENT_EX_TAGS.FILE_KEY.eq("t-mode"))
            .execute()
        val second = runWith(entries)

        assertEquals(
            setOf(hit.copy(name = "첫 타"), blank(2, seed3), start, mode.copy(enabled = true)),
            tags().toSet(),
        )
        assertEquals(ExTagCounts(alreadyApplied = 3), second.details!!.exTags)
    }

    @Test
    fun `an entry's targets are written when it is first applied, and never again`() {
        val entries =
            listOf(
                """{"key": "t-aim", "studentId": $student, "seedId": null, "name": "지정", "mark": "designate",
                   "order": 1, "targets": 2}""",
                """{"key": "t-hit-1", "studentId": $student, "seedId": "$seed2", "name": "1타", "mark": "strike",
                   "order": 2, "targets": 2}""",
                """{"key": "t-start", "studentId": $student, "seedId": null, "name": "시동", "mark": "start", "order": 3}""",
            )

        runWith(entries)

        // Added, filled, and added without `targets`; the blank seed of seed3 keeps the default.
        assertEquals(mapOf("t-aim" to 2, "t-hit-1" to 2, "t-start" to 1, null to 1), targetCounts())

        // An admin sets the aim tag back to one, and a later file drops `targets`: nothing changes.
        dsl
            .update(STUDENT_EX_TAGS)
            .set(STUDENT_EX_TAGS.TARGET_COUNT, 1.toShort())
            .where(STUDENT_EX_TAGS.FILE_KEY.eq("t-aim"))
            .execute()
        runWith(entries)
        runWith(entries.map { it.replace(""", "targets": 2""", "") })

        assertEquals(mapOf("t-aim" to 1, "t-hit-1" to 2, "t-start" to 1, null to 1), targetCounts())
    }

    @Test
    fun `a seeded tag someone already changed only gets the key`() {
        runImport()
        dsl
            .update(
                STUDENT_EX_TAGS,
            ).set(STUDENT_EX_TAGS.NAME, "관리자 이름")
            .where(STUDENT_EX_TAGS.SEED_ID.eq(seed2))
            .execute()
        dsl
            .update(
                STUDENT_EX_TAGS,
            ).set(STUDENT_EX_TAGS.ENABLED, false)
            .where(STUDENT_EX_TAGS.SEED_ID.eq(seed3))
            .execute()
        // Two targets set by an admin is a change too.
        insert(student, "other", null, null, seedId = "fake_extra", name = "추가 3")
        dsl
            .update(STUDENT_EX_TAGS)
            .set(STUDENT_EX_TAGS.TARGET_COUNT, 2.toShort())
            .where(STUDENT_EX_TAGS.SEED_ID.eq("fake_extra"))
            .execute()

        val result =
            runWith(
                listOf(
                    """{"key": "t-extra", "studentId": $student, "seedId": "fake_extra", "name": "지정", "mark": "designate", "order": 3}""",
                    """{"key": "t-hit-1", "studentId": $student, "seedId": "$seed2", "name": "1타", "mark": "strike", "order": 1}""",
                    // A switched-off tag is a changed one too: it is not switched on by the file.
                    """{"key": "t-hit-2", "studentId": $student, "seedId": "$seed3", "name": "2타", "mark": "strike", "order": 2}""",
                ),
            )

        assertEquals(
            listOf(
                blank(1, seed2).copy(name = "관리자 이름", fileKey = "t-hit-1"),
                blank(2, seed3).copy(enabled = false, fileKey = "t-hit-2"),
                Tag(student, "추가 3", "other", null, null, 9, true, "fake_extra", "t-extra"),
            ),
            tags(),
        )
        assertEquals(ExTagCounts(keyOnly = 3), result.details!!.exTags)
    }

    @Test
    fun `an entry with enabled false alone switches the seeded blank tag off and keeps the key`() {
        val off = """{"key": "t-extra-as-ex", "studentId": $student, "seedId": "$seed3", "enabled": false}"""

        val result = runWith(listOf(off))

        assertEquals(listOf(blank(1, seed2), blank(2, seed3).copy(enabled = false, fileKey = "t-extra-as-ex")), tags())
        assertEquals(ExTagCounts(seeded = 2, switchedOff = 1), result.details!!.exTags)

        // Switched on again by an admin, it stays on.
        dsl
            .update(
                STUDENT_EX_TAGS,
            ).set(STUDENT_EX_TAGS.ENABLED, true)
            .where(STUDENT_EX_TAGS.SEED_ID.eq(seed3))
            .execute()
        runWith(listOf(off))
        assertTrue(tags().all { it.enabled })
    }

    @Test
    fun `an entry that cannot be applied is a warning and is tried again on the next run`() {
        val entries =
            listOf(
                """{"key": "t-nobody", "studentId": 99999, "seedId": null, "name": "시동", "mark": "start", "order": 1}""",
                """{"key": "t-no-seed", "studentId": $student, "seedId": "missing", "enabled": false}""",
            )

        val result = runWith(entries)

        assertEquals(ImportStatus.SUCCEEDED, result.status, result.errorMessage)
        assertEquals(ExTagCounts(seeded = 2, skipped = 2), result.details!!.exTags)
        val warnings = result.details.warnings.filter { it.type == ImportWarningType.EX_TAG_SKIPPED.code }
        assertEquals(listOf("99999", "$student"), warnings.map { it.key })
        assertTrue("no student has the ID 99999" in warnings[0].message, warnings[0].message)
        assertTrue("has no tag of seed missing" in warnings[1].message, warnings[1].message)
        assertEquals(listOf(blank(1, seed2), blank(2, seed3)), tags())

        assertEquals(ExTagCounts(skipped = 2), runWith(entries).details!!.exTags)
    }

    @Test
    fun `a file that cannot be read fails the run before any data is written`() {
        val file = folder.resolve("ex-tags.json")
        file.writeText("""[{"key": "Bad Key", "studentId": 1}]""")

        val result = importerWithExTags(file.toUri().toString()).run(ImportTrigger.COMMAND)

        assertEquals(ImportResult.EXIT_FAILED, result.exitCode)
        assertTrue(result.errorMessage!!.startsWith("EX tag file"), result.errorMessage)
        assertEquals(0, dsl.fetchCount(STUDENT_EX_TAGS))
    }

    // ---- GET /students ----

    @Test
    fun `a student lists its enabled tags in order, and the others an empty list`() {
        runImport()
        insert(student, "charge", 2, null, order = 0, name = "2충전")
        insert(student, "mode", null, "on", order = 3, name = "꺼진 모드", enabled = false)
        dsl
            .update(
                STUDENT_EX_TAGS,
            ).set(STUDENT_EX_TAGS.ENABLED, false)
            .where(STUDENT_EX_TAGS.SEED_ID.eq(seed3))
            .execute()

        val students =
            json
                .readTree(
                    mockMvc
                        .get("/api/v1/students")
                        .andExpect { status { isOk() } }
                        .andReturn()
                        .response
                        .getContentAsString(Charsets.UTF_8),
                )["students"]
                .values()
                .associateBy { it["id"].intValue() }

        val tags = students.getValue(student)["exTags"]
        val first = tags[1]
        assertEquals(listOf("2충전", "추가 1"), tags.values().map { it["name"].stringValue() })
        assertEquals(
            setOf("id", "name", "mark", "number", "modeState", "order", "targetCount"),
            first.propertyNames().toSet(),
        )
        assertEquals(1, first["targetCount"].intValue())
        assertEquals("other", first["mark"].stringValue())
        assertTrue(first["number"].isNull && first["modeState"].isNull)
        assertEquals(1, first["order"].intValue())
        assertEquals(2, tags[0]["number"].intValue())
        students.values.filter { it["id"].intValue() != student }.forEach {
            assertEquals(0, it["exTags"].size(), "an empty list: $it")
        }
    }

    // ---- helpers ----

    /** [write] fails on the [constraint], named somewhere in the chain of causes. */
    private fun refused(
        constraint: String,
        write: () -> Unit,
    ) {
        val error = assertThrows<RuntimeException>(constraint) { write() }
        val messages = generateSequence<Throwable>(error) { it.cause }.joinToString(" | ") { it.message.orEmpty() }
        assertContains(messages, constraint)
    }

    private fun importerWithExTags(location: String) =
        BaseDataImporter(dsl, transactionManager, importProperties.copy(exTags = location))

    /** One run with a tag file holding [entries]. */
    private fun runWith(entries: List<String>): ImportResult {
        val file = folder.resolve("ex-tags.json")
        file.writeText(entries.joinToString(prefix = "[", postfix = "]"))
        return importerWithExTags(file.toUri().toString()).run(ImportTrigger.COMMAND)
    }

    /** Each tag's `target_count` by its file key. */
    private fun targetCounts(): Map<String?, Int> =
        dsl
            .select(STUDENT_EX_TAGS.FILE_KEY, STUDENT_EX_TAGS.TARGET_COUNT)
            .from(STUDENT_EX_TAGS)
            .fetch()
            .associate { it.value1() to it.value2()!!.toInt() }

    private fun tags(): List<Tag> =
        dsl.selectFrom(STUDENT_EX_TAGS).orderBy(STUDENT_EX_TAGS.ID).fetch().map { r ->
            Tag(
                r.studentId!!,
                r.name!!,
                r.mark!!,
                r.number?.toInt(),
                r.modeState,
                r.displayOrder!!,
                r.enabled!!,
                r.seedId,
                r.fileKey,
            )
        }

    private fun insert(
        studentId: Int,
        mark: String,
        number: Int?,
        modeState: String?,
        seedId: String? = null,
        fileKey: String? = null,
        order: Int = 9,
        name: String = "태그",
        enabled: Boolean = true,
    ) {
        dsl
            .insertInto(STUDENT_EX_TAGS)
            .set(STUDENT_EX_TAGS.STUDENT_ID, studentId)
            .set(STUDENT_EX_TAGS.NAME, name)
            .set(STUDENT_EX_TAGS.MARK, mark)
            .set(STUDENT_EX_TAGS.NUMBER, number?.toShort())
            .set(STUDENT_EX_TAGS.MODE_STATE, modeState)
            .set(STUDENT_EX_TAGS.DISPLAY_ORDER, order)
            .set(STUDENT_EX_TAGS.ENABLED, enabled)
            .set(STUDENT_EX_TAGS.SEED_ID, seedId)
            .set(STUDENT_EX_TAGS.FILE_KEY, fileKey)
            .set(STUDENT_EX_TAGS.CREATED_AT, at)
            .set(STUDENT_EX_TAGS.UPDATED_AT, at)
            .execute()
    }
}
