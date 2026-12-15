package mollu.archive.basedata

import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.GIMMICKS
import mollu.archive.jooq.tables.references.IMPORT_RUNS
import org.junit.jupiter.api.Test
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
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Tests 2 to 4 of plan step 10, section 7: the import of the boss gimmick file. Unless a test says
 * otherwise the file is `gimmicks-test.json` (alpha: 101, 102; bravo: 103).
 */
@AutoConfigureMockMvc
class GimmickImportTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    @TempDir
    lateinit var folder: Path

    private val json = JsonMapper.builder().build()

    private val at: OffsetDateTime = OffsetDateTime.of(2026, 1, 1, 0, 0, 0, 0, ZoneOffset.UTC)

    private val first = FileGimmick(101, "alpha", "테스트기믹01", GimmickCategory.FIELD_OBJECT, true, true, 1, true)
    private val second = FileGimmick(102, "alpha", "테스트기믹02", null, false, false, 2, true)
    private val third = FileGimmick(103, "bravo", "테스트기믹01", GimmickCategory.HP_PHASE, false, false, 1, false)

    @Test
    fun `the gimmicks go in after their bosses, and a second run writes nothing`() {
        // An empty database: the bosses the rows point at come from this same run.
        val firstRun = runImport()

        assertEquals(listOf(first, second, third), gimmicks())
        assertEquals(GimmickCounts(added = 3), firstRun.details!!.gimmicks)
        val times = times()

        val secondRun = runImport()

        assertEquals(listOf(first, second, third), gimmicks())
        assertEquals(GimmickCounts(unchanged = 3), secondRun.details!!.gimmicks)
        assertEquals(times, times(), "an unchanged row is not written")
        val stored =
            json.readTree(
                dsl
                    .select(IMPORT_RUNS.DETAILS)
                    .from(IMPORT_RUNS)
                    .where(IMPORT_RUNS.ID.eq(secondRun.runId))
                    .fetchSingle()
                    .value1()!!
                    .data(),
            )
        assertEquals(json.readTree("""{"added":0,"changed":0,"unchanged":3}"""), stored.get("gimmicks"))
        // Not one of the base data entities, and not in the five counts.
        assertEquals(setOf("boss", "student", "season"), secondRun.details.entities.keys)
        assertEquals(firstRun.counts.added, secondRun.counts.unchanged)
        assertEquals(35, firstRun.counts.added)
    }

    @Test
    fun `the file wins - every column it sets is corrected, one row at a time`() {
        runImport()
        val before = times()
        // Each change is in its own row or column, so that a column left out of the update shows.
        val changes =
            listOf(
                first.copy(name = "새 이름"),
                second.copy(category = GimmickCategory.STACK),
                first.copy(category = null),
                first.copy(playerAction = false),
                first.copy(arrowBefore = false),
                first.copy(displayOrder = 7),
                third.copy(active = true),
            )
        for (change in changes) {
            val rows = listOf(first, second, third).map { if (it.id == change.id) change else it }
            runWith(listOf(first, second, third))

            val result = runWith(rows)

            assertEquals(rows, gimmicks(), change.toString())
            assertEquals(GimmickCounts(changed = 1, unchanged = 2), result.details!!.gimmicks, change.toString())
        }
        assertEquals(before.getValue(101).first, times().getValue(101).first, "created_at stays")
        assertTrue(times().getValue(101).second > before.getValue(101).second, "updated_at moves")
    }

    @Test
    fun `rows that are only in the table stay, the common blocks among them`() {
        // clearBaseData emptied V6's common blocks (truncate cascade): put them back by hand.
        for (id in 1L..7L) insert(id, boss = null, name = "공용$id")
        runImport()
        insert(5000, boss = "alpha", name = "표에만 있는 기믹")
        val before = snapshot()

        val result = runWith(listOf(first, second))

        assertEquals(before, snapshot(), "103 and 5000 are not in the file, and nothing is deleted")
        assertEquals(GimmickCounts(unchanged = 2), result.details!!.gimmicks)
        assertEquals((1L..7L).toList() + listOf(101L, 102L, 103L, 5000L), gimmicks().map { it.id })
    }

    @Test
    fun `an ID that is another boss's gimmick stops the run and nothing changes`() {
        runImport()
        val before = snapshot()

        // 103 is bravo's. The rename of 101 before it must be rolled back too.
        val result = runWith(listOf(first.copy(name = "새 이름"), third.copy(boss = "alpha", name = "옮긴 기믹")))

        assertFailed(result, "gimmick 103", "a gimmick of boss bravo")
        assertEquals(before, snapshot())
    }

    @Test
    fun `an ID that is a common block stops the run`() {
        insert(101, boss = null, name = "공용")

        val result = runImport()

        assertFailed(result, "gimmick 101", "a common block")
        assertEquals(listOf("공용"), gimmicks().map { it.name })
        assertEquals(0, dsl.fetchCount(BOSSES), "the bosses of this run are rolled back")
    }

    @Test
    fun `a boss key that no boss has stops the run and rolls back the bosses`() {
        val result = runWith(listOf(first, second.copy(boss = "alhpa")))

        assertFailed(result, "gimmick 102", "no boss has the key alhpa")
        assertEquals(0, dsl.fetchCount(BOSSES))
        assertEquals(0, dsl.fetchCount(GIMMICKS))
    }

    @Test
    fun `a file that cannot be read fails the run before any data is written`() {
        val result = importerWithGimmicks("classpath:basedata/nothing.json").run(ImportTrigger.COMMAND)

        assertFailed(result, "gimmick file", "cannot be read")
        assertEquals(0, dsl.fetchCount(BOSSES))
    }

    @Test
    fun `after an import a generated ID starts at 10000`() {
        runImport()

        assertEquals(10000L, insertGenerated("관리 화면의 기믹"))

        // A row past the floor: the next run leaves the sequence past it.
        insert(20000, boss = "alpha", name = "더 큰 번호")
        runImport()
        assertEquals(20001L, insertGenerated("그다음 기믹"))
    }

    @Test
    fun `the real file puts the crane on Drumbarka and two gimmicks on Binah`() {
        // The made-up SchaleDB files have neither boss. Manual rows are not counted by the safety check.
        for (key in listOf("binah", "drumbarka")) insertManualBoss(key)

        val result = importerWithGimmicks(GimmickFile.DEFAULT_LOCATION).run(ImportTrigger.COMMAND)

        assertEquals(ImportStatus.SUCCEEDED, result.status, result.errorMessage)
        assertEquals(GimmickCounts(added = 8), result.details!!.gimmicks)
        val crane = palette("drumbarka").first()
        assertEquals(
            json.readTree(
                """
                {"id":103,"name":"크레인","category":"field_object","playerAction":true,
                 "displayOrder":1,"active":true,"arrowBefore":true,"studentTarget":false}
                """,
            ),
            crane,
        )
        assertEquals(
            listOf("크레인", "강철 집게", "왼쪽 컨트롤러", "오른쪽 컨트롤러", "방어 자세", "2페이즈"),
            palette("drumbarka").map { it["name"].stringValue() },
        )
        assertEquals(listOf("모래바람", "레이저"), palette("binah").map { it["name"].stringValue() })
    }

    // ---- helpers ----

    private fun palette(boss: String) =
        json
            .readTree(
                mockMvc
                    .get("/api/v1/bosses/$boss/gimmicks")
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response
                    .getContentAsString(Charsets.UTF_8),
            )["gimmicks"]
            .values()
            .toList()

    private fun importerWithGimmicks(location: String) =
        BaseDataImporter(
            dsl,
            transactionManager,
            importProperties.copy(corrections = NO_CORRECTIONS, gimmicks = location),
        )

    /** One run with a gimmick file holding [gimmicks]. The test names need no JSON escaping. */
    private fun runWith(gimmicks: List<FileGimmick>): ImportResult {
        val entries =
            gimmicks.joinToString { g ->
                val category = g.category?.let { "\"${it.code}\"" } ?: "null"
                """{"id": ${g.id}, "boss": "${g.boss}", "name": "${g.name}", "category": $category,
                   "playerAction": ${g.playerAction}, "arrowBefore": ${g.arrowBefore},
                   "displayOrder": ${g.displayOrder}, "active": ${g.active}}"""
            }
        val file = folder.resolve("gimmicks.json")
        file.writeText("""{"gimmicks": [$entries]}""")
        return importerWithGimmicks(file.toUri().toString()).run(ImportTrigger.COMMAND)
    }

    private fun assertFailed(
        result: ImportResult,
        vararg parts: String,
    ) {
        assertEquals(ImportResult.EXIT_FAILED, result.exitCode)
        val message = result.errorMessage!!
        for (part in parts) assertTrue(part in message, message)
        // An expected failure: the message alone, without an exception class name in front.
        assertTrue(message.startsWith("gimmick"), message)
        assertEquals(
            "failed",
            dsl
                .select(IMPORT_RUNS.STATUS)
                .from(IMPORT_RUNS)
                .where(IMPORT_RUNS.ID.eq(result.runId))
                .fetchSingle()
                .value1(),
        )
    }

    /** Every row, by ID, as the file would write it; a common block has the boss "". */
    private fun gimmicks(): List<FileGimmick> =
        dsl.selectFrom(GIMMICKS).orderBy(GIMMICKS.ID).fetch().map { r ->
            FileGimmick(
                r.id!!,
                r.bossKey.orEmpty(),
                r.name!!,
                r.category?.let(GimmickCategory::fromCode),
                r.playerAction!!,
                r.arrowBefore!!,
                r.displayOrder!!,
                r.active!!,
            )
        }

    private fun snapshot() =
        dsl
            .selectFrom(GIMMICKS)
            .orderBy(GIMMICKS.ID)
            .fetch()
            .map { it.intoMap() }

    /** `created_at` and `updated_at` by ID. */
    private fun times() = dsl.selectFrom(GIMMICKS).fetch().associate { it.id!! to (it.createdAt!! to it.updatedAt!!) }

    private fun insert(
        id: Long,
        boss: String?,
        name: String,
    ) {
        dsl
            .insertInto(GIMMICKS)
            .set(GIMMICKS.ID, id)
            .set(GIMMICKS.BOSS_KEY, boss)
            .set(GIMMICKS.NAME, name)
            .set(GIMMICKS.PLAYER_ACTION, false)
            .set(GIMMICKS.DISPLAY_ORDER, id.toInt())
            .set(GIMMICKS.ACTIVE, true)
            .set(GIMMICKS.CREATED_AT, at)
            .set(GIMMICKS.UPDATED_AT, at)
            .execute()
    }

    /** A row whose ID the sequence gives, as step 14's admin screen will make it. */
    private fun insertGenerated(name: String): Long =
        dsl
            .insertInto(GIMMICKS)
            .set(GIMMICKS.BOSS_KEY, "alpha")
            .set(GIMMICKS.NAME, name)
            .set(GIMMICKS.PLAYER_ACTION, false)
            .set(GIMMICKS.DISPLAY_ORDER, 1)
            .set(GIMMICKS.ACTIVE, true)
            .set(GIMMICKS.CREATED_AT, at)
            .set(GIMMICKS.UPDATED_AT, at)
            .returningResult(GIMMICKS.ID)
            .fetchSingle()
            .value1()!!

    private fun insertManualBoss(key: String) {
        dsl
            .insertInto(BOSSES)
            .set(BOSSES.KEY, key)
            .set(BOSSES.ORIGIN, Origin.MANUAL)
            .set(BOSSES.NAME, "보스 $key")
            .set(BOSSES.SUPPORTS_TOTAL_ASSAULT, true)
            .set(BOSSES.SUPPORTS_GRAND_ASSAULT, true)
            .set(BOSSES.ARMOR_TYPE, "heavy")
            .set(BOSSES.CREATED_AT, at)
            .set(BOSSES.UPDATED_AT, at)
            .execute()
    }
}
