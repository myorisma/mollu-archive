package mollu.archive.basedata

import mollu.archive.jooq.tables.references.IMPORT_RUNS
import mollu.archive.jooq.tables.references.STUDENT_ALIASES
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import tools.jackson.databind.json.JsonMapper
import java.nio.file.Path
import kotlin.io.path.writeText
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The student aliases of the base data import (spec section 10, step 11f; 6.2 `student_aliases`):
 * the made-up costume students of `variants/students-aliases.min.json` with
 * `student-aliases-test.json`. The rules themselves are tested in [StudentAliasesTest].
 */
@AutoConfigureMockMvc
class StudentAliasImportTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    @TempDir
    lateinit var folder: Path

    private val json = JsonMapper.builder().build()

    private fun importer(aliases: String = TEST_ALIASES) =
        BaseDataImporter(dsl, transactionManager, importProperties.copy(studentAliases = aliases))

    private fun run(aliases: String = TEST_ALIASES): ImportResult =
        importer(aliases).run(ImportTrigger.COMMAND, variant(students = "students-aliases.min.json"))

    private val expected =
        setOf(
            StudentAlias(92002, "수나다", AliasSource.RULE, true),
            StudentAlias(92003, "수나다", AliasSource.RULE, false),
            StudentAlias(92003, "수마나다", AliasSource.FILE, true),
            StudentAlias(92004, "무사아", AliasSource.RULE, true),
            StudentAlias(92004, "임사아", AliasSource.RULE, true),
            StudentAlias(92004, "공사아", AliasSource.SCHALEDB, true),
            StudentAlias(92005, "무사아", AliasSource.RULE, true),
            StudentAlias(92005, "임사아", AliasSource.RULE, true),
            StudentAlias(92005, "방사아", AliasSource.SCHALEDB, true),
            StudentAlias(92006, "수차카", AliasSource.RULE, true),
            StudentAlias(92008, "새파하", AliasSource.RULE, true),
            StudentAlias(92008, "뉴파하", AliasSource.RULE, true),
            StudentAlias(92008, "캠나나", AliasSource.FILE, true),
        )

    @Test
    fun `the import builds the aliases after the students and a second run does not repeat them`() {
        val first = run()

        assertEquals(ImportStatus.SUCCEEDED, first.status)
        assertEquals(expected, aliases())

        val second = run()

        assertEquals(ImportStatus.SUCCEEDED, second.status)
        assertEquals(expected, aliases())
        assertEquals(expected.size, dsl.fetchCount(STUDENT_ALIASES))
        assertEquals(first.details!!.warnings, second.details!!.warnings)
    }

    @Test
    fun `skipped file lines and collisions are warnings, one collision line per alias at the end`() {
        val result = run()

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        val warnings = result.details!!.warnings.filter { it.type.startsWith("alias") }
        assertEquals(
            listOf(
                ImportWarningType.ALIAS_SKIPPED to "99999",
                ImportWarningType.ALIAS_SKIPPED to "92001",
                ImportWarningType.ALIAS_SKIPPED to "92001",
                ImportWarningType.ALIAS_COLLISION to "92008",
                ImportWarningType.ALIAS_COLLISION to "92006",
            ),
            warnings.map { w -> ImportWarningType.entries.single { it.code == w.type } to w.key },
        )
        assertTrue(warnings.all { it.entity == BaseDataEntity.STUDENT.code })
        assertEquals(warnings, result.details.warnings.takeLast(warnings.size), "the alias lines come last")
        assertEquals(
            "별칭 겹침 \"캠나나\": 가진 학생 92008 파하(새해) file; 못 가진 학생 92001 나나(캠핑) rule (별칭 파일이 이김)",
            warnings[3].message,
        )
        assertEquals(
            "별칭 겹침 \"수차카\": 가진 학생 92006 자차카(수영복) rule; 못 가진 학생 92007 타차카(수영복) rule",
            warnings[4].message,
        )

        // The import history holds the same lines.
        val stored =
            json.readTree(
                dsl
                    .select(IMPORT_RUNS.DETAILS)
                    .from(IMPORT_RUNS)
                    .where(IMPORT_RUNS.ID.eq(result.runId))
                    .fetchSingle()
                    .value1()!!
                    .data(),
            )
        val messages = stored.get("warnings").values().map { it.get("message").stringValue() }
        assertTrue(warnings.all { it.message in messages }, messages.toString())
    }

    @Test
    fun `file rows follow the file - a line taken out is gone on the next run`() {
        run()
        val file = folder.resolve("aliases.json")
        file.writeText("""{"costumePrefixes": [], "aliases": []}""")

        val result = run(file.toUri().toString())

        val rows = aliases()
        assertTrue(rows.none { it.source == AliasSource.FILE }, rows.toString())
        // Without the file's lines the first student keeps 캠나나 and 92003 its rule alias, which
        // collides again; without the prefix table 무장 and 새해 give one prefix each.
        assertTrue(StudentAlias(92001, "캠나나", AliasSource.RULE, true) in rows)
        assertTrue(StudentAlias(92004, "임사아", AliasSource.RULE, true) !in rows)
        assertEquals(
            listOf("수나다", "수차카"),
            result.details!!
                .warnings
                .filter { it.type == ImportWarningType.ALIAS_COLLISION.code }
                .map { it.message.substringAfter('"').substringBefore('"') },
        )
    }

    @Test
    fun `a broken alias file fails the run and writes nothing`() {
        val file = folder.resolve("aliases.json")
        file.writeText("""{"costumePrefixes": [], "aliases": [{"studentId": "x", "alias": "가"}]}""")

        val result = run(file.toUri().toString())

        assertEquals(ImportStatus.FAILED, result.status)
        assertTrue(result.errorMessage!!.contains("studentId"), result.errorMessage)
        assertEquals(0, dsl.fetchCount(STUDENT_ALIASES))
    }

    @Test
    fun `GET students carries the enabled aliases`() {
        run()

        val body =
            json.readTree(
                mockMvc
                    .get("/api/v1/students")
                    .andReturn()
                    .response.contentAsByteArray,
            )
        val byId = body.get("students").values().associateBy { it.get("id").asInt() }

        fun aliasesOf(id: Int) =
            byId
                .getValue(id)
                .get("aliases")
                .values()
                .map { it.stringValue() }
                .toSet()
        assertEquals(setOf("수마나다"), aliasesOf(92003), "a turned-off alias is left out")
        assertEquals(setOf("무사아", "임사아", "공사아"), aliasesOf(92004))
        assertEquals(emptySet(), aliasesOf(92007))
        assertEquals(emptySet(), aliasesOf(91001), "a student without aliases has an empty list")
    }

    private fun aliases(): Set<StudentAlias> =
        dsl
            .selectFrom(STUDENT_ALIASES)
            .fetch()
            .map { StudentAlias(it.studentId!!, it.alias!!, codeOf<AliasSource>(it.source!!)!!, it.enabled!!) }
            .toSet()

    companion object {
        const val TEST_ALIASES = "classpath:basedata/student-aliases-test.json"
    }
}
