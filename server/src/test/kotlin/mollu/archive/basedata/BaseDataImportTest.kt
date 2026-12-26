package mollu.archive.basedata

import mollu.archive.basedata.schaledb.SchaleDbFiles
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbParser
import mollu.archive.basedata.schaledb.SchaleDbSourceException
import mollu.archive.jooq.tables.records.BossesRecord
import mollu.archive.jooq.tables.records.ImportRunsRecord
import mollu.archive.jooq.tables.records.SeasonsRecord
import mollu.archive.jooq.tables.records.StudentsRecord
import mollu.archive.jooq.tables.references.BASE_DATA_CORRECTIONS
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_TERRAINS
import mollu.archive.jooq.tables.references.GIMMICKS
import mollu.archive.jooq.tables.references.IMPORT_RUNS
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.SEASON_ARMOR_TYPES
import mollu.archive.jooq.tables.references.STUDENTS
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.transaction.support.TransactionTemplate
import tools.jackson.databind.JsonNode
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Test 4 of plan step 3, section 7: the import against the test database. */
class BaseDataImportTest : BaseDataDbTest() {
    @Autowired
    lateinit var dataSource: DataSource

    // -----------------------------------------------------------------------------------------
    // C1, C3: same input, same result; one import_runs row per run
    // -----------------------------------------------------------------------------------------

    @Test
    fun `C1 and C3 - the same input twice keeps the rows and leaves two succeeded runs`() {
        val first = runImport()
        val updatedAt = student(91001).updatedAt
        val second = runImport()

        assertEquals(20, dsl.fetchCount(STUDENTS))
        assertEquals(3, dsl.fetchCount(BOSSES))
        assertEquals(12, dsl.fetchCount(SEASONS))
        // The test corrections file always has one rejected correction (failed) and one orphan (warning).
        assertEquals(ImportCounts(added = 35, failed = 1), first.counts)
        assertEquals(ImportCounts(unchanged = 35, failed = 1), second.counts)
        assertEquals(
            mapOf(
                "boss" to ImportCounts(unchanged = 3),
                "student" to ImportCounts(unchanged = 20),
                "season" to ImportCounts(unchanged = 12, failed = 1),
            ),
            second.details!!.entities,
        )
        assertEquals(ImportResult.EXIT_ATTENTION, second.exitCode)
        assertEquals(updatedAt, student(91001).updatedAt, "an unchanged row is not written")

        val runs = runs()
        assertEquals(listOf("succeeded", "succeeded"), runs.map { it.status })
        val last = runs.last()
        assertEquals(second.runId, last.id)
        assertEquals("command", last.triggeredBy)
        assertEquals("schaledb", last.source)
        assertEquals("1700000001", last.sourceVersion)
        assertEquals(
            listOf(0, 0, 35, 0, 1),
            listOf(last.addedCount, last.changedCount, last.unchangedCount, last.missingCount, last.failedCount),
        )
        assertNotNull(last.finishedAt)
        assertNull(last.errorMessage)
    }

    @Test
    fun `a run with nothing to look at exits 0 and records its details`() {
        val result = importerWith().run(ImportTrigger.COMMAND)

        assertEquals(ImportResult.EXIT_OK, result.exitCode)
        assertEquals(ImportCounts(added = 35), result.counts)
        assertTrue(result.details!!.failures.isEmpty())
        assertTrue(result.details.warnings.isEmpty())
        val stored = storedDetails()
        // jsonb keeps object keys in its own order.
        assertEquals(setOf("boss", "student", "season"), stored.get("entities").propertyNames().toSet())
        assertEquals(
            20,
            stored
                .get("entities")
                .get("student")
                .get("added")
                .intValue(),
        )
        assertEquals(35, stored.get("added").size())
    }

    @Test
    fun `the source snapshot holds the imported facts and reads back equal`() {
        importerWith().run(ImportTrigger.COMMAND)

        val season = season("jp", "grand_assault", 1)
        val snapshot = BaseDataJson.readOrNull(season.source, SeasonFacts::class.java)
        assertNotNull(snapshot)
        assertEquals("alpha", snapshot.bossKey)
        assertEquals(
            mapOf(
                ArmorType.LIGHT to Difficulty.INSANE,
                ArmorType.HEAVY to Difficulty.TORMENT,
                ArmorType.SPECIAL to Difficulty.TORMENT,
            ),
            snapshot.armorTypes,
        )
        assertEquals(
            listOf("heavy" to "torment", "light" to "insane", "special" to "torment"),
            dsl
                .selectFrom(SEASON_ARMOR_TYPES)
                .where(SEASON_ARMOR_TYPES.SEASON_ID.eq(season.id))
                .orderBy(SEASON_ARMOR_TYPES.ARMOR_TYPE)
                .fetch()
                .map { it.armorType to it.openDifficulty },
        )
        assertEquals(listOf("street", "outdoor"), terrains("alpha"))
        assertNull(boss("bravo").maxDifficultyGlobal)
    }

    // -----------------------------------------------------------------------------------------
    // C2: corrections
    // -----------------------------------------------------------------------------------------

    @Test
    fun `C2 - corrections win over the source, survive runs and are released when removed`() {
        insertAdminCorrection("student", "91002", "name", "\"테스트학생02(관리자)\"")

        runImport()
        runImport()
        assertEquals("테스트학생01(보정)", student(91001).name)
        assertEquals("테스트학생02(관리자)", student(91002).name)
        assertEquals(
            setOf(
                Triple("student", "91001", "file"),
                Triple("student", "91002", "admin"),
                Triple("student", "99999", "file"),
            ),
            dsl
                .selectFrom(BASE_DATA_CORRECTIONS)
                .where(BASE_DATA_CORRECTIONS.ENTITY.eq("student"))
                .fetch()
                .map { Triple(it.entity, it.entityKey, it.origin) }
                .toSet(),
        )

        val changed = runImport(variant(students = "students-changed.min.json"))
        assertEquals("테스트학생01(보정)", student(91001).name, "the correction wins over the changed source")
        assertEquals("테스트학생01(변경)", BaseDataJson.readOrNull(student(91001).source, StudentFacts::class.java)?.name)
        assertEquals(
            1,
            changed.details!!
                .entities
                .getValue("student")
                .changed,
        )
        assertEquals(listOf(RowFields("student", "91001", listOf("name"))), changed.details.changed)
        val warning = changed.warnings(ImportWarningType.CORRECTED_SOURCE_CHANGED).single()
        assertEquals("91001" to listOf("name"), warning.key to warning.fields)
        assertEquals(ImportResult.EXIT_ATTENTION, changed.exitCode)

        dsl.deleteFrom(BASE_DATA_CORRECTIONS).where(BASE_DATA_CORRECTIONS.ORIGIN.eq("admin")).execute()
        val released = runImport()
        assertEquals("테스트학생02", student(91002).name)
        assertTrue(RowFields("student", "91002", listOf("name")) in released.details!!.correctionsApplied)

        val withoutFile = importerWith().run(ImportTrigger.COMMAND)
        assertEquals("테스트학생01", student(91001).name, "an entry removed from the file is released")
        assertEquals(0, dsl.fetchCount(BASE_DATA_CORRECTIONS))
        assertEquals(ImportResult.EXIT_OK, withoutFile.exitCode)
    }

    @Test
    fun `a form number comes from a correction only and stays across runs (plan step 8, test 6)`() {
        insertAdminCorrection("student", "91002", "formNo", "2")

        runImport()
        runImport()
        assertEquals(2.toShort(), student(91002).formNo)
        assertNull(student(91001).formNo)
        // The source has no form number: the snapshot keeps the imported facts.
        assertNull(BaseDataJson.readOrNull(student(91002).source, StudentFacts::class.java)?.formNo)

        // The source changing other fields leaves it alone.
        runImport(variant(students = "students-changed.min.json"))
        assertEquals(2.toShort(), student(91002).formNo)

        // Removing the correction empties it again.
        dsl.deleteFrom(BASE_DATA_CORRECTIONS).where(BASE_DATA_CORRECTIONS.ORIGIN.eq("admin")).execute()
        runImport()
        assertNull(student(91002).formNo)
    }

    @Test
    fun `the recruit kind is written as its code, and none as null`() {
        importerWith().run(ImportTrigger.COMMAND, variant(students = "students-kind.min.json"))

        assertEquals(
            listOf("regular", "limited", "welfare", "fes", "archive", null, null, null),
            (91001..91008).map { student(it).recruitKind },
        )
        val snapshot = BaseDataJson.readOrNull(student(91002).source, StudentFacts::class.java)
        assertEquals(RecruitKind.LIMITED, snapshot?.recruitKind)
        // The same made-up file gives StarGrade 3, 2, 7 (none) and "3" (none).
        assertEquals(listOf<Short?>(3, 2, null, null), (91001..91004).map { student(it).starGrade })
        // And Position Front, Back, Middle, "Rear" (none) and none (my students plan 3).
        assertEquals(listOf("front", "back", "middle", null, null), (91001..91005).map { student(it).position })
    }

    /**
     * The 명함's recruit line (spec 11.1, 11.2): Global students only, never in `source`; none for
     * every student while `official_lines_hidden` is on, and back on the next run after it is off.
     */
    @Test
    fun `the recruit line is kept for Global students only, and none while the lines are taken down`() {
        val lines = variant(students = "students-line.min.json")
        importerWith().run(ImportTrigger.COMMAND, lines)

        val first = "지어낸 모집 대사입니다.\n두 번째 줄도 지어냈어요."
        assertEquals(
            listOf(first, null, null, null, null, null, "가".repeat(200)),
            (91001..91007).map { student(it).officialLine },
        )
        assertTrue("지어낸" !in student(91001).source!!.data(), "the line is not in the source snapshot")

        dsl
            .insertInto(OPERATION_FLAGS)
            .set(OPERATION_FLAGS.FLAG, OFFICIAL_LINES_HIDDEN)
            .set(OPERATION_FLAGS.SCOPE, "")
            .set(OPERATION_FLAGS.SET_AT, OffsetDateTime.now())
            .execute()
        importerWith().run(ImportTrigger.COMMAND, lines)
        assertEquals(List(7) { null }, (91001..91007).map { student(it).officialLine })

        dsl.deleteFrom(OPERATION_FLAGS).execute()
        importerWith().run(ImportTrigger.COMMAND, lines)
        assertEquals(first, student(91001).officialLine)
    }

    /**
     * The birthday (spec 6.2, home plan 4): stored as month and day, none for an odd value, and the
     * student still imports. A later run with another value replaces it.
     */
    @Test
    fun `the birthday is stored as month and day, and an odd one is none`() {
        importerWith().run(ImportTrigger.COMMAND, variant(students = "students-birthday.min.json"))

        assertEquals(
            listOf(3 to 12, null, null, null, null, 2 to 29, null, 12 to 31),
            (91001..91008).map { id ->
                student(id).let { s -> s.birthMonth?.let { it.toInt() to s.birthDay!!.toInt() } }
            },
        )
        assertTrue("birth" !in student(91001).source!!.data().lowercase(), "the birthday is not in the source snapshot")
    }

    @Test
    fun `the recruit kind is read back, so a second import of the same source leaves the students alone`() {
        val kinds = variant(students = "students-kind.min.json")
        importerWith().run(ImportTrigger.COMMAND, kinds)
        val updatedAt = student(91002).updatedAt
        val second = importerWith().run(ImportTrigger.COMMAND, kinds)

        val details = second.details!!
        assertEquals(emptyList(), details.correctionsApplied.filter { it.entity == "student" })
        assertEquals(emptyList(), details.changed.filter { it.entity == "student" })
        assertEquals(ImportCounts(unchanged = dsl.fetchCount(STUDENTS)), details.entities["student"])
        assertEquals(updatedAt, student(91002).updatedAt, "an unchanged row is not written")
    }

    @Test
    fun `a correction sets the recruit kind over the source`() {
        val kinds = variant(students = "students-kind.min.json")
        insertAdminCorrection("student", "91006", "recruitKind", "\"fes\"")
        importerWith().run(ImportTrigger.COMMAND, kinds)

        assertEquals("fes", student(91006).recruitKind)
        assertEquals("limited", student(91002).recruitKind)
    }

    @Test
    fun `a unique item comes from Gear released in Japan, and the other form only when it is a student`() {
        // With Gear released in Japan, without Gear, with an empty Gear and with Japan false.
        val gear = variant(students = "students-gear.min.json")
        importerWith().run(ImportTrigger.COMMAND, gear)

        assertEquals(
            listOf(true, false, false, false, true, false),
            (91001..91006).map { student(it).hasUniqueItem },
        )
        assertEquals(91006, student(91005).linkedStudentId)
        assertEquals(91005, student(91006).linkedStudentId)
        assertNull(student(91007).linkedStudentId, "a link to no student is left out")
        assertNull(student(91009).linkedStudentId)
        val snapshot = BaseDataJson.readOrNull(student(91001).source, StudentFacts::class.java)
        assertEquals(true, snapshot?.hasUniqueItem)

        // A correction may set both; one that names no student is rejected.
        insertAdminCorrection("student", "91002", "hasUniqueItem", "true")
        insertAdminCorrection("student", "91003", "linkedStudentId", "99997")
        val corrected = importerWith().run(ImportTrigger.COMMAND, gear)
        assertEquals(true, student(91002).hasUniqueItem)
        assertNull(student(91003).linkedStudentId)
        assertTrue(
            corrected.details!!.failures.any {
                it.key == "91003" && it.reason == ImportFailureReason.INVALID_CORRECTION.code
            },
            corrected.details.failures.toString(),
        )
    }

    @Test
    fun `a source snapshot written before form numbers still reads`() {
        runImport()
        val stored = student(91001).source!!.data()
        val old = BaseDataJson.mapper.readTree(stored) as tools.jackson.databind.node.ObjectNode
        assertTrue(old.has("formNo"))
        old.remove("formNo")

        val read = BaseDataJson.readOrNull(org.jooq.JSON.valueOf(old.toString()), StudentFacts::class.java)
        assertNotNull(read)
        assertNull(read.formNo)
        assertEquals(91001, read.id)
    }

    @Test
    fun `an admin correction wins over a file entry with the same key`() {
        insertAdminCorrection("student", "91001", "name", "\"테스트학생01(관리자)\"")

        val result = runImport()

        assertEquals("테스트학생01(관리자)", student(91001).name)
        assertEquals(listOf(CorrectionRef("student", "91001", "name")), result.details!!.skippedFileCorrections)
        assertEquals(
            "admin",
            dsl
                .select(BASE_DATA_CORRECTIONS.ORIGIN)
                .from(BASE_DATA_CORRECTIONS)
                .where(BASE_DATA_CORRECTIONS.ENTITY_KEY.eq("91001"))
                .fetchSingle()
                .value1(),
        )
    }

    @Test
    fun `a JSON null correction empties subArmorType`() {
        runImport()

        val alpha = boss("alpha")
        assertNull(alpha.subArmorType)
        assertEquals(ArmorType.LIGHT, BaseDataJson.readOrNull(alpha.source, BossFacts::class.java)?.subArmorType)
    }

    @Test
    fun `a correction naming an unknown boss is rejected and the season keeps its imported boss`() {
        val result = runImport()

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        val failure = result.failures(ImportFailureReason.INVALID_CORRECTION).single()
        assertEquals("season" to "jp/total_assault/3", failure.entity to failure.key)
        assertTrue("bossKey" in failure.message)
        assertEquals("bravo", season("jp", "total_assault", 3).bossKey)
        assertEquals(12, dsl.fetchCount(SEASONS))
        assertEquals("테스트학생01(보정)", student(91001).name, "the other corrections are applied")
    }

    @Test
    fun `a correction without a row is a warning, not a failure`() {
        val result = runImport()

        val warning = result.warnings(ImportWarningType.ORPHAN_CORRECTION).single()
        assertEquals(Triple("student", "99999", listOf("name")), Triple(warning.entity, warning.key, warning.fields))
        assertTrue(result.details!!.failures.none { it.key == "99999" })
        assertEquals(1, result.counts.failed)
        val stored =
            storedDetails().get("warnings").values().map {
                it.get("type").stringValue() to
                    it.get("key").stringValue()
            }
        assertTrue("orphanCorrection" to "99999" in stored)
    }

    // -----------------------------------------------------------------------------------------
    // Missing rows and the safety check
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a student missing from the source is kept and marked, and unmarked when back`() {
        runImport()

        val missing = runImport(variant(students = "students-one-missing.min.json"))
        assertEquals(20, dsl.fetchCount(STUDENTS))
        assertNotNull(student(91005).sourceMissingSince)
        assertEquals("테스트학생05", student(91005).name)
        assertEquals(ImportCounts(unchanged = 19, missing = 1), missing.details!!.entities.getValue("student"))
        assertEquals(listOf(RowRef("student", "91005")), missing.details.missing)
        assertEquals(1, runs().last().missingCount)

        val back = runImport()
        assertNull(student(91005).sourceMissingSince)
        assertEquals(0, back.counts.missing)
        assertEquals(listOf(RowRef("student", "91005")), back.details!!.reappeared)
    }

    @Test
    fun `an input that lacks most students fails the run and changes nothing`() {
        runImport()
        val before = snapshot()

        val result = runImport(variant(students = "students-mostly-missing.min.json"))

        assertEquals(ImportResult.EXIT_FAILED, result.exitCode)
        assertEquals(ImportStatus.FAILED, result.status)
        assertTrue("safety check" in result.errorMessage!!)
        val run = runs().last()
        assertEquals("failed", run.status)
        assertEquals(result.errorMessage, run.errorMessage)
        assertNotNull(run.finishedAt)
        assertEquals(before, snapshot())
    }

    @Test
    fun `an entity without any entries fails the run even on an empty database`() {
        val files = SchaleDbFixtures.files()
        val result =
            runImport {
                SchaleDbFiles(
                    files.config,
                    "{}".toByteArray(),
                    files.raids,
                    files.events,
                    files.localization,
                    files.items,
                    files.equipment,
                    files.enemies,
                    files.groups,
                    files.currency,
                    files.furniture,
                )
            }

        assertEquals(ImportResult.EXIT_FAILED, result.exitCode)
        assertTrue("0 student entries" in result.errorMessage!!)
        assertEquals(0, dsl.fetchCount(BOSSES), "nothing is written")
    }

    // -----------------------------------------------------------------------------------------
    // Items that fail alone
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a student with an unknown armor type fails alone and keeps its row`() {
        val clean = importerWith()
        clean.run(ImportTrigger.COMMAND)
        val before = student(91003)

        val result = clean.run(ImportTrigger.COMMAND, variant(students = "students-bad-armor.min.json"))

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(ImportCounts(unchanged = 19, failed = 1), result.details!!.entities.getValue("student"))
        assertEquals(ImportCounts(unchanged = 34, failed = 1), result.counts)
        val failure = result.details.failures.single()
        assertEquals(Triple("student", "91003", "invalidItem"), Triple(failure.entity, failure.key, failure.reason))
        assertEquals(before, student(91003))
        assertNull(student(91003).sourceMissingSince)

        clearBaseData()
        val fresh = clean.run(ImportTrigger.COMMAND, variant(students = "students-bad-armor.min.json"))
        assertEquals(ImportCounts(added = 19, failed = 1), fresh.details!!.entities.getValue("student"))
        assertEquals(19, dsl.fetchCount(STUDENTS), "the other students are imported")
    }

    @Test
    fun `a season whose RaidId matches no boss fails alone and keeps its row`() {
        val clean = importerWith()
        clean.run(ImportTrigger.COMMAND)
        val before = season("jp", "total_assault", 5)

        val result = clean.run(ImportTrigger.COMMAND, variant(raids = "raids-unknown-raidid.min.json"))

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(ImportCounts(unchanged = 11, failed = 1), result.details!!.entities.getValue("season"))
        val failure = result.details.failures.single()
        assertEquals(
            Triple("season", "jp/total_assault/5", "unknownBoss"),
            Triple(failure.entity, failure.key, failure.reason),
        )
        assertEquals(before, season("jp", "total_assault", 5))
        assertEquals("charlie", before.bossKey)
        assertNull(before.sourceMissingSince)
    }

    @Test
    fun `a season outside its boss's terrains is a warning`() {
        val result = importerWith().run(ImportTrigger.COMMAND, variant(raids = "raids-terrain-outside-boss.min.json"))

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(0, result.counts.failed)
        val warning = result.warnings(ImportWarningType.SEASON_TERRAIN_OUTSIDE_BOSS).single()
        assertEquals("global/grand_assault/2", warning.key)
        assertTrue("indoor" in warning.message && "alpha" in warning.message)
    }

    @Test
    fun `a 분해 student with 복합장갑 is imported`() {
        val result = importerWith().run(ImportTrigger.COMMAND, variant(students = "students-chemical.min.json"))

        assertEquals(0, result.counts.failed)
        assertEquals("chemical" to "composite", student(91003).attackType to student(91003).defenseType)
    }

    @Test
    fun `a 분해 boss with 복합장갑 is imported`() {
        val result = importerWith().run(ImportTrigger.COMMAND, variant(raids = "raids-chemical.min.json"))

        assertEquals(0, result.counts.failed)
        val charlie = boss("charlie")
        assertEquals(
            listOf("chemical", "chemical", "composite", "composite"),
            listOf(charlie.attackType, charlie.attackTypeInsane, charlie.armorType, charlie.subArmorType),
        )
    }

    // -----------------------------------------------------------------------------------------
    // Manual rows
    // -----------------------------------------------------------------------------------------

    @Test
    fun `manual rows are read but never changed`() {
        dsl.execute(
            "insert into bosses (key, external_id, origin, name, supports_total_assault, supports_grand_assault, " +
                "armor_type, created_at, updated_at) " +
                "values ('zeta', null, 'manual', '수동보스', true, false, 'heavy', now(), now())",
        )
        dsl.execute(
            "insert into students (id, origin, name, role, attack_type, defense_type, released_jp, released_global, " +
                "created_at, updated_at) " +
                "values (99001, 'manual', '수동학생01', 'striker', 'mystic', 'light', true, false, now(), now()), " +
                "(91002, 'manual', '수동학생02', 'special', 'sonic', 'heavy', true, true, now(), now())",
        )
        dsl.execute(
            "insert into seasons (region, content, external_id, season_display, boss_key, terrain, starts_at, " +
                "ends_at, origin, created_at, updated_at) " +
                "values ('jp', 'total_assault', null, 'M1', 'zeta', 'indoor', '2020-01-01T00:00:00Z', " +
                "'2020-01-02T00:00:00Z', 'manual', now(), now())",
        )
        insertAdminCorrection("student", "91002", "name", "\"수동학생02(보정)\"")
        val before = manualRows()

        val first = runImport()
        val second = runImport()

        assertEquals(before, manualRows())
        for (result in listOf(first, second)) {
            val failure = result.failures(ImportFailureReason.MANUAL_ROW_EXISTS).single()
            assertEquals("student" to "91002", failure.entity to failure.key)
            assertEquals(0, result.counts.missing)
            assertTrue(result.details!!.missing.isEmpty())
            val warning = result.warnings(ImportWarningType.CORRECTION_ON_MANUAL_ROW).single()
            assertEquals("student" to "91002", warning.entity to warning.key)
        }
        assertEquals(ImportCounts(added = 19, failed = 1), first.details!!.entities.getValue("student"))
        assertEquals(ImportCounts(unchanged = 19, failed = 1), second.details!!.entities.getValue("student"))
        assertEquals(ImportCounts(unchanged = 3), second.details.entities.getValue("boss"))
        assertEquals(21, dsl.fetchCount(STUDENTS))
        assertEquals(13, dsl.fetchCount(SEASONS))
    }

    // -----------------------------------------------------------------------------------------
    // Seasons
    // -----------------------------------------------------------------------------------------

    @Test
    fun `two BETA seasons of the same region and content are separate rows`() {
        runImport()

        val beta =
            dsl
                .selectFrom(SEASONS)
                .where(SEASONS.REGION.eq("jp"), SEASONS.CONTENT.eq("total_assault"), SEASONS.SEASON_DISPLAY.eq("BETA"))
                .orderBy(SEASONS.EXTERNAL_ID)
                .fetch()
        assertEquals(listOf(1, 2), beta.map { it.externalId })
        assertEquals(listOf("alpha", "charlie"), beta.map { it.bossKey })
        assertNotEquals(beta[0].id, beta[1].id)
    }

    // -----------------------------------------------------------------------------------------
    // Failed runs
    // -----------------------------------------------------------------------------------------

    @Test
    fun `a failed fetch or a broken file leaves one failed run and the data as it was`() {
        runImport()
        val before = snapshot()

        val offline = runImport { throw SchaleDbSourceException("source offline") }
        assertEquals(ImportResult.EXIT_FAILED, offline.exitCode)
        assertEquals("source offline", offline.errorMessage)
        assertEquals(listOf("succeeded", "failed"), runs().map { it.status })
        assertEquals("source offline", runs().last().errorMessage)

        val broken = runImport(variant(students = "broken.json"))
        assertEquals(ImportResult.EXIT_FAILED, broken.exitCode)
        assertTrue("students: not valid JSON" in broken.errorMessage!!)

        val swapped = runImport(variant(config = "config-regions-swapped.min.json"))
        assertEquals(ImportResult.EXIT_FAILED, swapped.exitCode)

        assertEquals(listOf("succeeded", "failed", "failed", "failed"), runs().map { it.status })
        assertTrue(runs().drop(1).all { it.finishedAt != null && it.addedCount == 0 })
        assertEquals(before, snapshot())
    }

    @Test
    fun `a corrections file that cannot be read or is not valid JSON fails the run`() {
        val unreadable = importerWith("classpath:basedata/no-such-corrections.json").run(ImportTrigger.COMMAND)
        assertEquals(ImportResult.EXIT_FAILED, unreadable.exitCode)
        assertTrue("cannot be read" in unreadable.errorMessage!!)

        val broken = importerWith("classpath:basedata/corrections-broken.json").run(ImportTrigger.COMMAND)
        assertEquals(ImportResult.EXIT_FAILED, broken.exitCode)
        assertTrue("not valid JSON" in broken.errorMessage!!)

        assertEquals(listOf("failed", "failed"), runs().map { it.status })
        assertEquals(broken.errorMessage, runs().last().errorMessage)
        assertEquals(0, dsl.fetchCount(STUDENTS))
        assertEquals(0, dsl.fetchCount(BASE_DATA_CORRECTIONS))
    }

    @Test
    fun `the writes of T2 join its transaction and roll back when it fails after writing`() {
        val data = SchaleDbParser(importProperties.schaledb.baseUrl).parse(SchaleDbFixtures.files())
        val corrections = CorrectionsFile.read(importProperties.corrections)
        val gimmicks = GimmickFile.read(importProperties.gimmicks)
        val now = OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS)

        assertFailsWith<IllegalStateException> {
            TransactionTemplate(transactionManager).executeWithoutResult {
                BaseDataImportRun(
                    BaseDataTables(dsl),
                    data,
                    corrections,
                    gimmicks,
                    StudentAliasFileContent.EMPTY,
                    emptyList(),
                    emptyList(),
                    now,
                ).execute()
                assertEquals(20, dsl.fetchCount(STUDENTS), "written inside the transaction")
                assertEquals(4, dsl.fetchCount(BASE_DATA_CORRECTIONS), "the file is synced inside it too")
                assertEquals(3, dsl.fetchCount(GIMMICKS))
                error("fails after the writes")
            }
        }

        val tables =
            listOf(STUDENTS, BOSSES, BOSS_TERRAINS, SEASONS, SEASON_ARMOR_TYPES, BASE_DATA_CORRECTIONS, GIMMICKS)
        for (table in tables) {
            assertEquals(0, dsl.fetchCount(table), "${table.name} is rolled back")
        }
    }

    @Test
    fun `a run left running for over an hour is marked interrupted, a recent one is left alone`() {
        val stale = insertRunningRun("2 hours")
        val recent = insertRunningRun("1 minute")

        val result = runImport()

        val runs = runs().associateBy { it.id }
        assertEquals("failed", runs.getValue(stale).status)
        assertEquals(BaseDataImporter.INTERRUPTED, runs.getValue(stale).errorMessage)
        assertNotNull(runs.getValue(stale).finishedAt)
        assertEquals("running", runs.getValue(recent).status)
        assertNull(runs.getValue(recent).finishedAt)
        assertEquals("succeeded", runs.getValue(result.runId).status)
    }

    @Test
    fun `a run fails while another import holds the lock`() {
        dataSource.connection.use { connection ->
            connection.createStatement().use {
                it.execute("select pg_advisory_lock(hashtext('mollu.import:' || current_schema()))")
            }
            try {
                val result = runImport()
                assertEquals(ImportResult.EXIT_FAILED, result.exitCode)
                assertTrue("another base data import" in result.errorMessage!!)
                assertEquals(0, dsl.fetchCount(STUDENTS))
            } finally {
                connection.createStatement().use {
                    it.execute("select pg_advisory_unlock(hashtext('mollu.import:' || current_schema()))")
                }
            }
        }
        assertEquals(ImportResult.EXIT_ATTENTION, runImport().exitCode, "the lock is free again")
    }

    // -----------------------------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------------------------

    private fun student(id: Int): StudentsRecord = dsl.selectFrom(STUDENTS).where(STUDENTS.ID.eq(id)).fetchSingle()

    private fun boss(key: String): BossesRecord = dsl.selectFrom(BOSSES).where(BOSSES.KEY.eq(key)).fetchSingle()

    private fun terrains(bossKey: String): List<String?> =
        dsl
            .select(BOSS_TERRAINS.TERRAIN)
            .from(BOSS_TERRAINS)
            .where(BOSS_TERRAINS.BOSS_KEY.eq(bossKey))
            .fetch(BOSS_TERRAINS.TERRAIN)
            .sortedBy { Terrain.fromCode(it!!) }

    private fun season(
        region: String,
        content: String,
        externalId: Int,
    ): SeasonsRecord =
        dsl
            .selectFrom(SEASONS)
            .where(SEASONS.REGION.eq(region), SEASONS.CONTENT.eq(content), SEASONS.EXTERNAL_ID.eq(externalId))
            .fetchSingle()

    private fun runs(): List<ImportRunsRecord> = dsl.selectFrom(IMPORT_RUNS).orderBy(IMPORT_RUNS.ID).fetch()

    private fun storedDetails(): JsonNode = BaseDataJson.mapper.readTree(runs().last().details!!.data())

    /** Rows with array columns (`battle_seconds`) as lists, so two reads compare equal. */
    private fun List<Map<String, Any?>>.comparable(): List<Map<String, Any?>> =
        map { row -> row.mapValues { (_, value) -> if (value is Array<*>) value.toList() else value } }

    /** Every base data row, to show that a failed run changed nothing. */
    private fun snapshot(): List<List<Map<String, Any?>>> =
        listOf(
            studentRows(),
            dsl
                .selectFrom(BOSSES)
                .orderBy(BOSSES.KEY)
                .fetch()
                .intoMaps()
                .comparable(),
            dsl
                .selectFrom(BOSS_TERRAINS)
                .orderBy(BOSS_TERRAINS.BOSS_KEY, BOSS_TERRAINS.TERRAIN)
                .fetch()
                .intoMaps(),
            dsl
                .selectFrom(SEASONS)
                .orderBy(SEASONS.ID)
                .fetch()
                .intoMaps(),
            dsl
                .selectFrom(SEASON_ARMOR_TYPES)
                .orderBy(SEASON_ARMOR_TYPES.SEASON_ID, SEASON_ARMOR_TYPES.ARMOR_TYPE)
                .fetch()
                .intoMaps(),
            dsl
                .selectFrom(BASE_DATA_CORRECTIONS)
                .orderBy(BASE_DATA_CORRECTIONS.ENTITY, BASE_DATA_CORRECTIONS.ENTITY_KEY, BASE_DATA_CORRECTIONS.FIELD)
                .fetch()
                .intoMaps(),
        )

    private fun manualRows(): List<List<Map<String, Any?>>> =
        listOf(
            dsl
                .selectFrom(STUDENTS)
                .where(STUDENTS.ORIGIN.eq("manual"))
                .orderBy(STUDENTS.ID)
                .fetch()
                .intoMaps(),
            dsl
                .selectFrom(BOSSES)
                .where(BOSSES.ORIGIN.eq("manual"))
                .fetch()
                .intoMaps()
                .comparable(),
            dsl
                .selectFrom(SEASONS)
                .where(SEASONS.ORIGIN.eq("manual"))
                .fetch()
                .intoMaps(),
        )

    private fun insertAdminCorrection(
        entity: String,
        key: String,
        field: String,
        jsonValue: String,
    ) {
        dsl.execute(
            "insert into base_data_corrections " +
                "(entity, entity_key, field, corrected_value, origin, note, updated_at) " +
                "values (?, ?, ?, cast(? as jsonb), 'admin', 'test', now())",
            entity,
            key,
            field,
            jsonValue,
        )
    }

    private fun insertRunningRun(age: String): Long =
        dsl
            .resultQuery(
                "insert into import_runs (source, triggered_by, status, started_at, added_count, changed_count, " +
                    "unchanged_count, missing_count, failed_count) " +
                    "values ('schaledb', 'command', 'running', now() - cast(? as interval), 0, 0, 0, 0, 0) returning id",
                age,
            ).fetchSingle()
            .get(0, Long::class.java)

    private fun ImportResult.failures(reason: ImportFailureReason): List<ImportFailure> =
        details!!.failures.filter { it.reason == reason.code }

    private fun ImportResult.warnings(type: ImportWarningType): List<ImportWarning> =
        details!!.warnings.filter { it.type == type.code }
}
