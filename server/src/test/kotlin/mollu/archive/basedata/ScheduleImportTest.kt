package mollu.archive.basedata

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Terrain
import mollu.archive.basedata.schaledb.OptionalFile
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.basedata.schaledb.copy
import mollu.archive.jooq.tables.records.GameEventsRecord
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.IMPORT_RUNS
import mollu.archive.jooq.tables.references.JP_ONLY_TIME_ATTACKS
import mollu.archive.jooq.tables.references.SCHEDULE_OBSERVATIONS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TIME_ATTACK_RULES
import mollu.archive.schedule.DungeonType
import mollu.archive.schedule.MultiFloorRaidDetails
import mollu.archive.schedule.PickupDetails
import mollu.archive.schedule.PickupRunType
import mollu.archive.schedule.ScheduleJson
import mollu.archive.schedule.ScheduleKind
import mollu.archive.schedule.ScheduleObservations
import mollu.archive.schedule.TimeAttackDetails
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The future schedule's part of the import against the test database (plan
 * 2026-11-29-future-schedule, section 8): `game_events`, `schedule_observations`, and the
 * Q10 rule that a part that cannot be read is an ERROR line while the rest is applied.
 */
@ExtendWith(OutputCaptureExtension::class)
class ScheduleImportTest : BaseDataDbTest() {
    @Test
    fun `importing twice keeps the event and observation rows as they are`() {
        val first = importerWith().run(ImportTrigger.COMMAND)
        val events = gameEvents()
        val observations = observationRows()
        val second = importerWith().run(ImportTrigger.COMMAND)

        assertEquals(ImportResult.EXIT_OK, first.exitCode)
        assertEquals(ImportResult.EXIT_OK, second.exitCode)
        assertEquals(4, dsl.fetchCount(GAME_EVENTS))
        assertEquals(6, dsl.fetchCount(SCHEDULE_OBSERVATIONS))
        assertEquals(events, gameEvents(), "unchanged events are not written")
        assertEquals(observations, observationRows(), "recorded observations are left as they are")
        assertEquals(ScheduleCounts(added = 4), first.details!!.schedule.gameEvents)
        assertEquals(ScheduleCounts(unchanged = 4), second.details!!.schedule.gameEvents)
        assertEquals(ScheduleCounts(added = 6), first.details.schedule.observations)
        assertEquals(ScheduleCounts(unchanged = 6), second.details.schedule.observations)
        // Kept apart from the five counts of import_runs.
        assertEquals(ImportCounts(unchanged = 35), second.counts)
    }

    @Test
    fun `events carry both regions and the Korean name`() {
        importerWith().run(ImportTrigger.COMMAND)

        val original = gameEvent(901, "first")
        assertEquals(Instant.ofEpochSecond(1700000000), original.jpStartsAt!!.toInstant())
        assertEquals(Instant.ofEpochSecond(1710000000), original.globalEndsAt!!.toInstant())
        assertEquals("테스트이벤트하나", original.name)
        val rerun = gameEvent(901, "rerun")
        assertNull(rerun.globalStartsAt)
        assertEquals("테스트이벤트하나", rerun.name, "the name is the event's, whatever the run")
        assertEquals("테스트이벤트둘", gameEvent(902, "permanent").name)
    }

    @Test
    fun `the open pickups, time attacks and multi floor raids of both regions are recorded`() {
        importerWith().run(ImportTrigger.COMMAND)

        val jp = ScheduleObservations(dsl).read(Region.JP)
        val global = ScheduleObservations(dsl).read(Region.GLOBAL)
        assertEquals(
            listOf("pickup 91018", "pickup 91001", "multi_floor_raid 1000002"),
            jp.map { "${it.kind.code} ${it.sourceId}" },
        )
        // 91018 is not released in the global service yet: a first run. 91001 is: a rerun.
        assertEquals(
            listOf(PickupRunType.FIRST, PickupRunType.RERUN),
            jp.filter { it.kind == ScheduleKind.PICKUP }.map { (it.details as PickupDetails).runType },
        )
        assertEquals(
            listOf("multi_floor_raid 1000001", "pickup 91002-91003", "time_attack 1"),
            global.map { "${it.kind.code} ${it.sourceId}" },
        )
        // Nobody was released in the global service before the first run.
        assertEquals(PickupDetails(listOf(91002, 91003), PickupRunType.FIRST), global[1].details)
        assertEquals("테스트층보스알파", (global[0].details as MultiFloorRaidDetails).bossName)
        assertEquals(Instant.ofEpochSecond(1799000000), global[1].startsAt.toInstant())
    }

    @Test
    fun `a later pickup of a recorded student is a rerun`() {
        importerWith().run(ImportTrigger.COMMAND)
        val later =
            SchaleDbSource {
                val files = SchaleDbFixtures.files()
                files.copy(
                    config =
                        String(files.config)
                            .replace(
                                """"characters": [91002, 91003], "start": 1799000000""",
                                """"characters": [91003, 91004], "start": 1800100000""",
                            ).replace(
                                """"start": 1800100000, "end": 1800000000""",
                                """"start": 1800100000, "end": 1801000000""",
                            ).toByteArray(),
                )
            }

        val result = importerWith().run(ImportTrigger.COMMAND, later)

        assertEquals(ImportResult.EXIT_OK, result.exitCode)
        val pickups =
            ScheduleObservations(dsl)
                .read(Region.GLOBAL)
                .filter { it.kind == ScheduleKind.PICKUP }
                .map { it.details as PickupDetails }
        // 91004 was released before this run; 91003 has an earlier recorded pickup.
        assertEquals(
            listOf(
                PickupDetails(listOf(91002, 91003), PickupRunType.FIRST),
                PickupDetails(listOf(91003, 91004), PickupRunType.RERUN),
            ),
            pickups,
        )
    }

    @Test
    fun `a pickup of a new and a recorded student is split into a first and a rerun row`() {
        importerWith().run(ImportTrigger.COMMAND)
        val later =
            SchaleDbSource {
                val files = SchaleDbFixtures.files()
                files.copy(
                    config =
                        String(files.config)
                            .replace(
                                """"characters": [91018, 91001], "start": 1800000000, "end": 1801000000""",
                                """"characters": [91018, 91017], "start": 1802000000, "end": 1803000000""",
                            ).toByteArray(),
                )
            }

        val result = importerWith().run(ImportTrigger.COMMAND, later)

        assertEquals(ImportResult.EXIT_OK, result.exitCode)
        val start = Instant.ofEpochSecond(1802000000)
        val added =
            ScheduleObservations(dsl)
                .read(Region.JP)
                .filter { it.kind == ScheduleKind.PICKUP && it.startsAt.toInstant() == start }
        // 91017 is new and not in the global service: a first run. 91018 has an earlier pickup.
        assertEquals(
            listOf("91017 first", "91018 rerun"),
            added.map { "${it.sourceId} ${(it.details as PickupDetails).runType.code}" }.sorted(),
        )
        assertEquals(listOf(91017), (added.single { it.sourceId == "91017" }.details as PickupDetails).studentIds)
    }

    @Test
    fun `a recorded pickup keeps its run type when the student's release changes`() {
        importerWith().run(ImportTrigger.COMMAND)
        val before = observationRows()
        val released =
            SchaleDbSource {
                val files = SchaleDbFixtures.files()
                val students = String(files.students)
                val changed =
                    students.replace(""""IsReleased": [true, false, false]""", """"IsReleased": [true, true, false]""")
                check(changed != students) { "the fixture of 91018 changed" }
                files.copy(students = changed.toByteArray())
            }

        val result = importerWith().run(ImportTrigger.COMMAND, released)

        assertEquals(ImportResult.EXIT_OK, result.exitCode)
        assertEquals(ScheduleCounts(unchanged = 6), result.details!!.schedule.observations)
        assertEquals(before, observationRows(), "no new row, and the stored run type stays")
        val pickup = ScheduleObservations(dsl).read(Region.JP).single { it.sourceId == "91018" }
        assertEquals(PickupRunType.FIRST, (pickup.details as PickupDetails).runType)
        assertEquals(
            true,
            dsl
                .select(STUDENTS.RELEASED_GLOBAL)
                .from(STUDENTS)
                .where(STUDENTS.ID.eq(91018))
                .fetchSingle()
                .value1(),
            "the release did change",
        )
    }

    @Test
    fun `a failed safety check throws the base data away and keeps the schedule record`(output: CapturedOutput) {
        importerWith().run(ImportTrigger.COMMAND)
        val students =
            dsl
                .selectFrom(STUDENTS)
                .orderBy(STUDENTS.ID)
                .fetch()
                .intoMaps()
        val observations = observationRows().map { withoutRunFields(it) - "details" }
        val events = gameEvents().map(::withoutRunFields)
        // As if the earlier runs had missed them: the failed run must add them back.
        dsl.execute("truncate table schedule_observations, game_events")

        val result =
            importerWith().run(ImportTrigger.COMMAND, variant(students = "students-mostly-missing.min.json"))

        assertEquals(ImportResult.EXIT_FAILED, result.exitCode)
        assertTrue("safety check" in result.errorMessage!!, result.errorMessage)
        assertEquals(
            students,
            dsl
                .selectFrom(STUDENTS)
                .orderBy(STUDENTS.ID)
                .fetch()
                .intoMaps(),
            "base data as it was",
        )
        assertEquals(events, gameEvents().map(::withoutRunFields))
        assertEquals(observations, observationRows().map { withoutRunFields(it) - "details" })
        // The run types come from the stored release flags, not from the thrown-away students file:
        // 91018 is still not in the global service, and 91002 and 91003 now are.
        assertEquals(
            listOf("91018 first", "91001 rerun", "91002-91003 rerun"),
            listOf(Region.JP, Region.GLOBAL).flatMap { region ->
                ScheduleObservations(dsl)
                    .read(region)
                    .filter { it.kind == ScheduleKind.PICKUP }
                    .map { "${it.sourceId} ${(it.details as PickupDetails).runType.code}" }
            },
        )
        assertEquals(ScheduleCounts(added = 6), result.details!!.schedule.observations)
        val run =
            dsl
                .selectFrom(IMPORT_RUNS)
                .orderBy(IMPORT_RUNS.ID.desc())
                .limit(1)
                .fetchSingle()
        assertEquals("failed", run.status)
        assertEquals(result.errorMessage, run.errorMessage)
        val stored = BaseDataJson.mapper.readTree(run.details!!.data())
        assertEquals(6, stored["schedule"]["observations"]["added"].asInt())
        assertEquals(0, stored["entities"].size(), "no base data counts on a failed run")
        assertErrorLine(output, "the schedule record was saved (events added 4, changed 0; observations added 6")
        assertTrue(output.all.lines().none { "schedule record was not saved" in it })
    }

    @Test
    fun `a schedule record that fails after the base data went in exits 2 with an ERROR line`(output: CapturedOutput) {
        val result = withGameEventsHidden { importerWith().run(ImportTrigger.COMMAND) }

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(ImportStatus.SUCCEEDED, result.status)
        assertEquals(20, dsl.fetchCount(STUDENTS), "the base data went in")
        assertEquals(0, dsl.fetchCount(SCHEDULE_OBSERVATIONS), "the schedule part rolled back as a whole")
        assertEquals(0, dsl.fetchCount(GAME_EVENTS))
        assertEquals(
            listOf(BaseDataImporter.RECORD),
            result.details!!
                .schedule.problems
                .map { it.source },
        )
        val run = lastRun()
        assertEquals("succeeded", run.status)
        val stored = BaseDataJson.mapper.readTree(run.details!!.data())
        assertEquals(BaseDataImporter.RECORD, stored["schedule"]["problems"][0]["source"].asString())
        assertTrue(stored["entities"].size() > 0, "the base data counts stay")
        assertErrorLine(output, "the schedule record was not saved (run ${result.runId})")
    }

    @Test
    fun `a failed base data and a failed schedule record exit 1 and say the record was not saved`(
        output: CapturedOutput,
    ) {
        importerWith().run(ImportTrigger.COMMAND)
        dsl.execute("truncate table schedule_observations")

        val result =
            withGameEventsHidden {
                importerWith().run(ImportTrigger.COMMAND, variant(students = "students-mostly-missing.min.json"))
            }

        assertEquals(ImportResult.EXIT_FAILED, result.exitCode)
        assertTrue("safety check" in result.errorMessage!!, result.errorMessage)
        assertEquals(0, dsl.fetchCount(SCHEDULE_OBSERVATIONS))
        assertEquals(
            listOf(BaseDataImporter.RECORD),
            result.details!!
                .schedule.problems
                .map { it.source },
        )
        val run = lastRun()
        assertEquals("failed", run.status)
        assertEquals(result.errorMessage, run.errorMessage)
        assertErrorLine(output, "; the schedule record was not saved")
        assertErrorLine(output, "the schedule record was not saved (run ${result.runId})")
    }

    @Test
    fun `a run stopped by the lock saves no schedule record and says so`(output: CapturedOutput) {
        dsl.connection { connection ->
            connection.createStatement().use {
                it.execute("select pg_advisory_lock(hashtext('mollu.import:' || current_schema()))")
            }
            try {
                val result = importerWith().run(ImportTrigger.COMMAND)

                assertEquals(ImportResult.EXIT_FAILED, result.exitCode)
                assertNull(result.details)
                assertEquals(0, dsl.fetchCount(SCHEDULE_OBSERVATIONS))
                assertErrorLine(output, "the schedule record was not saved")
            } finally {
                connection.createStatement().use {
                    it.execute("select pg_advisory_unlock(hashtext('mollu.import:' || current_schema()))")
                }
            }
        }
    }

    /**
     * The no-success alarm (plan Q10) counts the line `Base data import succeeded` through a log
     * metric filter in infra/terraform/prod/monitoring.tf. A run that applied data (exit 0 or 2)
     * writes it once; a failed run (exit 1) never does.
     */
    @Test
    fun `the success line the no-success alarm counts comes on exit 0 and 2, not on 1`(output: CapturedOutput) {
        fun successLines() = output.all.lines().count { it.contains(SUCCESS_LINE) }

        val ok = importerWith().run(ImportTrigger.COMMAND)
        assertEquals(ImportResult.EXIT_OK, ok.exitCode)
        assertEquals(1, successLines())

        val attention =
            importerWith().run(ImportTrigger.COMMAND, variant(events = SchaleDbFixtures.text("""{"Events": "gone"}""")))
        assertEquals(ImportResult.EXIT_ATTENTION, attention.exitCode)
        assertEquals(2, successLines())

        val failed =
            importerWith().run(ImportTrigger.COMMAND, variant(students = "students-mostly-missing.min.json"))
        assertEquals(ImportResult.EXIT_FAILED, failed.exitCode)
        assertEquals(2, successLines(), "a failed run writes no success line")
    }

    @Test
    fun `unreadable events are an ERROR line, and everything else is applied`(output: CapturedOutput) {
        val result =
            importerWith().run(ImportTrigger.COMMAND, variant(events = SchaleDbFixtures.text("""{"Events": "gone"}""")))

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(ImportStatus.SUCCEEDED, result.status)
        assertEquals(20, dsl.fetchCount(STUDENTS), "the base data is applied")
        assertEquals(6, dsl.fetchCount(SCHEDULE_OBSERVATIONS), "the observations are recorded")
        assertEquals(0, dsl.fetchCount(GAME_EVENTS))
        assertEquals(
            listOf("events"),
            result.details!!
                .schedule.problems
                .map { it.source },
        )
        assertErrorLine(output, "schedule data events could not be read, the rest was applied")
    }

    @Test
    fun `missing current pickups and raids are ERROR lines, and everything else is applied`(output: CapturedOutput) {
        val source =
            SchaleDbSource {
                val files = SchaleDbFixtures.files()
                files.copy(
                    config =
                        String(files.config)
                            // Japan's list under another name: CurrentGacha is missing.
                            .replace(""""CurrentGacha": [{"characters": [91018""", """"Gone": [{"characters": [91018""")
                            .replace(
                                Regex(""""CurrentRaid": \[(\s*\{"type": "TimeAttack)"""),
                                """"CurrentRaid": {}, "Old": [$1""",
                            ).toByteArray(),
                )
            }

        val result = importerWith().run(ImportTrigger.COMMAND, source)

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(
            listOf("pickup/jp", "time_attack/global", "multi_floor_raid/global"),
            result.details!!
                .schedule.problems
                .map { it.source },
        )
        assertEquals(4, dsl.fetchCount(GAME_EVENTS), "the events are applied")
        assertEquals(20, dsl.fetchCount(STUDENTS))
        // What could be read is still recorded: Japan's raid and the global pickup.
        assertEquals(
            listOf("jp multi_floor_raid", "global pickup"),
            dsl
                .selectFrom(SCHEDULE_OBSERVATIONS)
                .orderBy(SCHEDULE_OBSERVATIONS.ID)
                .fetch()
                .map { "${it.region} ${it.kind}" },
        )
        assertErrorLine(output, "schedule data pickup/jp could not be read")
        assertErrorLine(output, "schedule data multi_floor_raid/global could not be read")
    }

    @Test
    fun `names that cannot be had keep the stored names`(output: CapturedOutput) {
        importerWith().run(ImportTrigger.COMMAND)

        val result =
            importerWith().run(
                ImportTrigger.COMMAND,
                variant(localization = OptionalFile.Unavailable("GET x answered HTTP 403, expected 200")),
            )

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(ScheduleCounts(unchanged = 4), result.details!!.schedule.gameEvents)
        assertEquals("테스트이벤트하나", gameEvent(901, "first").name)
        assertErrorLine(output, "schedule data eventNames could not be read")
    }

    @Test
    fun `a changed source updates the event, and an event that leaves the source is kept`() {
        importerWith().run(ImportTrigger.COMMAND)
        val events =
            SchaleDbFixtures.text(
                """{"Events": [{"Id": 902, "Original": {"EventOpenJp": 1800000000, "EventCloseJp": 1801000000,
                | "EventOpenGlobal": 1809000000, "EventCloseGlobal": 1810000000}}]}
                """.trimMargin(),
            )

        val result = importerWith().run(ImportTrigger.COMMAND, variant(events = events))

        assertEquals(ScheduleCounts(changed = 1), result.details!!.schedule.gameEvents)
        assertEquals(Instant.ofEpochSecond(1809000000), gameEvent(902, "first").globalStartsAt!!.toInstant())
        assertEquals(4, dsl.fetchCount(GAME_EVENTS))
    }

    @Test
    fun `SchaleDB's no-end close is stored as no end, also over a row an earlier import wrote`() {
        importerWith().run(ImportTrigger.COMMAND)
        // As an import before this rule wrote SchaleDB's "no end".
        dsl.execute(
            "update game_events set global_ends_at = cast('2099-12-31T15:00:00Z' as timestamptz) " +
                "where event_id = 901 and run_type = 'first'",
        )
        dsl.execute("truncate table schedule_observations")
        val open =
            SchaleDbSource {
                val files = SchaleDbFixtures.files()
                val events = String((files.events as OptionalFile.Read).bytes)
                val config = String(files.config)
                files.copy(
                    events =
                        OptionalFile.Read(
                            events
                                .replace(
                                    """"EventCloseGlobal": 1710000000""",
                                    """"EventCloseGlobal": 4102412400""",
                                ).toByteArray(),
                        ),
                    config =
                        config
                            .replace(
                                """"start": 1799000000, "end": 1800000000}""",
                                """"start": 1799000000, "end": 4102412400}""",
                            ).toByteArray(),
                )
            }

        val result = importerWith().run(ImportTrigger.COMMAND, open)

        assertEquals(ImportResult.EXIT_OK, result.exitCode)
        assertEquals(ScheduleCounts(changed = 1, unchanged = 3), result.details!!.schedule.gameEvents)
        assertNull(gameEvent(901, "first").globalEndsAt)
        val pickup = ScheduleObservations(dsl).read(Region.GLOBAL).single { it.kind == ScheduleKind.PICKUP }
        assertNull(pickup.endsAt)
    }

    @Test
    fun `the Japan-only time attacks follow SchaleDB's list`() {
        val first = importerWith().run(ImportTrigger.COMMAND)
        val second = importerWith().run(ImportTrigger.COMMAND)

        assertEquals(ImportResult.EXIT_OK, first.exitCode)
        assertEquals(ScheduleCounts(added = 1), first.details!!.schedule.jpOnlyTimeAttacks)
        assertEquals(ScheduleCounts(unchanged = 1), second.details!!.schedule.jpOnlyTimeAttacks)
        assertEquals(
            listOf(
                2 to
                    TimeAttackDetails(
                        2,
                        DungeonType.ESCORT,
                        Terrain.INDOOR,
                        listOf(ArmorType.HEAVY),
                        BossAttackType.NORMAL,
                    ),
            ),
            jpOnlyRows(),
        )

        // Drill 2 comes out on Global and drill 1 is (as if) Japan-only now, with other facts.
        val later =
            raidsChanged {
                it
                    .replace(
                        """"Id": 2, "IsReleased": [true, false, false]""",
                        """"Id": 2, "IsReleased": [true, true, false]""",
                    ).replace(
                        """"Id": 1, "IsReleased": [true, true, true]""",
                        """"Id": 1, "IsReleased": [true, false, true]""",
                    )
            }
        val third = importerWith().run(ImportTrigger.COMMAND, laterAnd(later))

        assertEquals(ImportResult.EXIT_OK, third.exitCode)
        assertEquals(ScheduleCounts(added = 1, removed = 1), third.details!!.schedule.jpOnlyTimeAttacks)
        assertEquals(listOf(1), jpOnlyRows().map { it.first })

        val shooting = raidsChanged { it.replace(""""DungeonType": "Shooting"""", """"DungeonType": "Defense"""") }
        val fourth = importerWith().run(ImportTrigger.COMMAND, laterAnd(later, shooting))
        assertEquals(ScheduleCounts(changed = 1), fourth.details!!.schedule.jpOnlyTimeAttacks)
        assertEquals(DungeonType.DEFENSE, (jpOnlyRows().single().second as TimeAttackDetails).dungeonType)
    }

    @Test
    fun `an unreadable Japan-only list is an ERROR line, keeps the stored rows, and the rest is applied`(
        output: CapturedOutput,
    ) {
        importerWith().run(ImportTrigger.COMMAND)
        dsl.execute("truncate table schedule_observations, game_events")
        val broken =
            raidsChanged {
                it.replace(""""Id": 1, "IsReleased": [true, true, true]""", """"Id": 1, "IsReleased": "all"""")
            }

        val result = importerWith().run(ImportTrigger.COMMAND, laterAnd(broken))

        assertEquals(ImportResult.EXIT_ATTENTION, result.exitCode)
        assertEquals(ImportStatus.SUCCEEDED, result.status)
        assertEquals(
            listOf("time_attack/jp_only"),
            result.details!!
                .schedule.problems
                .map { it.source },
        )
        assertEquals(ScheduleCounts(), result.details.schedule.jpOnlyTimeAttacks)
        assertEquals(listOf(2), jpOnlyRows().map { it.first }, "the stored set is kept")
        assertEquals(4, dsl.fetchCount(GAME_EVENTS), "the events are applied")
        assertEquals(6, dsl.fetchCount(SCHEDULE_OBSERVATIONS), "the observations are recorded")
        assertEquals(20, dsl.fetchCount(STUDENTS), "the base data is applied")
        assertErrorLine(output, "schedule data time_attack/jp_only could not be read, the rest was applied")
    }

    /** Spec 6.2 v1.185: the drill rules follow SchaleDB's list; an unreadable list keeps them. */
    @Test
    fun `the drill rules follow SchaleDB's list, and an unreadable rule list keeps them`() {
        val first = importerWith().run(ImportTrigger.COMMAND)
        val second = importerWith().run(ImportTrigger.COMMAND)

        assertEquals(ScheduleCounts(added = 2), first.details!!.schedule.timeAttackRules)
        assertEquals(ScheduleCounts(unchanged = 2), second.details!!.schedule.timeAttackRules)
        val rules =
            """[{"icon": "timeattackgeas_icon_fake_a", "name": "가짜 규칙 하나"}, """ +
                """{"icon": "timeattackgeas_icon_fake_b", "name": "가짜 규칙 둘"}]"""
        assertEquals(listOf(1 to rules, 2 to "[]"), ruleRows())

        // Drill 2 leaves SchaleDB, and a rule of drill 1 is renamed.
        val later =
            raidsChanged {
                it
                    .replace(
                        """"Id": 2, "IsReleased": [true, false, false]""",
                        """"Id": 9, "IsReleased": [true, false, false]""",
                    ).replace("가짜 규칙 둘", "가짜 규칙 셋")
            }
        val third = importerWith().run(ImportTrigger.COMMAND, laterAnd(later))
        assertEquals(ScheduleCounts(added = 1, changed = 1, removed = 1), third.details!!.schedule.timeAttackRules)
        assertEquals(listOf(1, 9), ruleRows().map { it.first })

        // A rule of drill 1 that no longer reads: its stored rules are kept, not removed.
        val renamed = ruleRows().first()
        val broken =
            raidsChanged {
                it
                    .replace(
                        """"Id": 2, "IsReleased": [true, false, false]""",
                        """"Id": 9, "IsReleased": [true, false, false]""",
                    ).replace("""{"Id": 14}]]""", """{"Id": 15}]]""")
            }
        val unread = importerWith().run(ImportTrigger.COMMAND, laterAnd(broken))
        assertEquals(ScheduleCounts(unchanged = 1), unread.details!!.schedule.timeAttackRules)
        assertEquals(listOf(renamed, 9 to "[]"), ruleRows())

        val gone = raidsChanged { it.replace(""""TimeAttackRules"""", """"Gone"""") }
        val fourth = importerWith().run(ImportTrigger.COMMAND, laterAnd(gone))
        assertEquals(ImportResult.EXIT_ATTENTION, fourth.exitCode)
        assertEquals(ScheduleCounts(), fourth.details!!.schedule.timeAttackRules)
        assertEquals(listOf(1, 9), ruleRows().map { it.first }, "the stored rules are kept")
    }

    private fun ruleRows() =
        dsl
            .selectFrom(TIME_ATTACK_RULES)
            .orderBy(TIME_ATTACK_RULES.TIME_ATTACK_ID)
            .fetch()
            .map { it.timeAttackId!! to it.rules!!.data() }

    @Test
    fun `a welfare student's event is the earliest opening event whose currency lists it`() {
        // 91018 is a welfare student; both made-up events list it, 901 opens first. 91001 and 91017
        // are listed too but are not welfare students.
        val welfare =
            SchaleDbSource {
                val files = SchaleDbFixtures.files()
                val text = String(files.students)
                val changed = text.replace(""""Id": 91018,""", """"Id": 91018, "IsLimited": [2, 2, 2],""")
                check(changed != text)
                files.copy(students = changed.toByteArray())
            }

        val first = importerWith().run(ImportTrigger.COMMAND, welfare)

        assertEquals(ImportResult.EXIT_OK, first.exitCode)
        assertEquals(listOf(91018 to 901), welfareRows())

        // A run without the welfare mark drops the row; a run without the items file keeps them.
        importerWith().run(ImportTrigger.COMMAND, welfare)
        val noItems =
            SchaleDbSource { welfare.fetch().copy(items = OptionalFile.Unavailable("test")) }
        val kept = importerWith().run(ImportTrigger.COMMAND, noItems)
        assertEquals(ImportResult.EXIT_ATTENTION, kept.exitCode)
        assertEquals(listOf(91018 to 901), welfareRows(), "the stored set is kept")
        importerWith().run(ImportTrigger.COMMAND)
        assertEquals(emptyList(), welfareRows())
    }

    private fun welfareRows() =
        dsl
            .fetch("select id, welfare_event_id from students where welfare_event_id is not null order by id")
            .map { (it.get(0) as Int) to (it.get(1) as Int) }

    /** The fixture files with the raids file changed by [change]. */
    @Test
    fun `a stored multi floor raid row gets the boss name and key it lacked, and nothing else changes`() {
        // Written before bossName and bossKey existed: a past Japan round SchaleDB no longer lists
        // as open, and one whose name was already stored.
        val old = """{"multiFloorRaidId":1000001,"terrain":"street","armorTypes":["light"]}"""
        val named = """{"multiFloorRaidId":1000002,"terrain":"outdoor","armorTypes":["heavy"],"bossName":"남긴이름"}"""
        insertObservation("multi_floor_raid", old, region = "jp", sourceId = "1000001")
        insertObservation("multi_floor_raid", named, region = "jp", sourceId = "1000002-old")
        val before = observationRows().associateBy { "${it["region"]} ${it["source_id"]}" }

        importerWith().run(ImportTrigger.COMMAND)

        val after = observationRows().associateBy { "${it["region"]} ${it["source_id"]}" }
        val filled = ScheduleJson.read(ScheduleKind.MULTI_FLOOR_RAID, after["jp 1000001"]!!["details"] as String)
        assertEquals(
            MultiFloorRaidDetails(
                1000001,
                Terrain.STREET,
                listOf(ArmorType.LIGHT),
                "테스트층보스알파",
                "fake",
                BossAttackType.EXPLOSION,
            ),
            filled,
        )
        val kept = ScheduleJson.read(ScheduleKind.MULTI_FLOOR_RAID, after["jp 1000002-old"]!!["details"] as String)
        assertEquals("남긴이름", (kept as MultiFloorRaidDetails).bossName, "a stored name is not replaced")
        assertEquals("fake", kept.bossKey)
        for (id in listOf("jp 1000001", "jp 1000002-old")) {
            assertEquals(before[id]!! - "details", after[id]!! - "details", "only the details change")
        }
    }

    @Test
    fun `a confirmed multi floor raid entry gets the boss name and key it lacked`() {
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values ('https://example.com/n', current_date, 'kr', " +
                "'multi_floor_raid', now(), now() + interval '7 days', false, cast(? as jsonb), now())",
            """{"multiFloorRaidId":1000002,"terrain":"outdoor","armorTypes":["heavy"]}""",
        )

        importerWith().run(ImportTrigger.COMMAND)

        val details =
            ScheduleJson.read(
                ScheduleKind.MULTI_FLOOR_RAID,
                dsl.fetchValue("select details::text from schedule_entries") as String,
            ) as MultiFloorRaidDetails
        assertEquals("테스트층보스브라보", details.bossName)
        assertEquals("fake", details.bossKey)
        assertEquals(Terrain.OUTDOOR, details.terrain)
    }

    @Test
    fun `stored multi floor raid and time attack rows get the attack type they lacked`() {
        // Written before attackType existed (plan 5: the next import fills it).
        insertObservation(
            "multi_floor_raid",
            """{"multiFloorRaidId":1000001,"terrain":"street","armorTypes":["light"],"bossName":"남긴이름"}""",
            region = "jp",
            sourceId = "1000001-old",
        )
        insertObservation(
            "time_attack",
            """{"timeAttackId":2,"dungeonType":"escort","terrain":"indoor","armorTypes":["heavy"]}""",
            region = "jp",
            sourceId = "2-old",
        )
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values ('https://example.com/n', current_date, 'kr', " +
                "'time_attack', now(), now() + interval '7 days', false, cast(? as jsonb), now())",
            """{"timeAttackId":2,"dungeonType":"escort","terrain":"indoor","armorTypes":["heavy"]}""",
        )

        importerWith().run(ImportTrigger.COMMAND)

        val after = observationRows().associateBy { "${it["region"]} ${it["source_id"]}" }
        val raid =
            ScheduleJson.read(ScheduleKind.MULTI_FLOOR_RAID, after["jp 1000001-old"]!!["details"] as String)
                as MultiFloorRaidDetails
        assertEquals(BossAttackType.EXPLOSION, raid.attackType, "the highest difficulty's value")
        assertEquals("남긴이름", raid.bossName)
        val drill =
            ScheduleJson.read(ScheduleKind.TIME_ATTACK, after["jp 2-old"]!!["details"] as String) as TimeAttackDetails
        assertEquals(
            TimeAttackDetails(2, DungeonType.ESCORT, Terrain.INDOOR, listOf(ArmorType.HEAVY), BossAttackType.NORMAL),
            drill,
        )
        val entry =
            ScheduleJson.read(
                ScheduleKind.TIME_ATTACK,
                dsl.fetchValue("select details::text from schedule_entries") as String,
            ) as TimeAttackDetails
        assertEquals(BossAttackType.NORMAL, entry.attackType)
    }

    @Test
    fun `a stored attack type that differs from the source is kept`() {
        // The source says explosion for this raid and normal for this drill; the fill writes only nulls.
        insertObservation(
            "multi_floor_raid",
            """{"multiFloorRaidId":1000001,"terrain":"street","armorTypes":["light"],"attackType":"pierce"}""",
            region = "jp",
            sourceId = "1000001-kept",
        )
        dsl.execute(
            "insert into schedule_entries (source_url, notice_date, region, kind, starts_at, ends_at, " +
                "after_maintenance, details, created_at) values ('https://example.com/n', current_date, 'kr', " +
                "'time_attack', now(), now() + interval '7 days', false, cast(? as jsonb), now())",
            """{"timeAttackId":2,"dungeonType":"escort","terrain":"indoor","armorTypes":["heavy"],"attackType":"pierce"}""",
        )

        importerWith().run(ImportTrigger.COMMAND)

        val raid =
            ScheduleJson.read(
                ScheduleKind.MULTI_FLOOR_RAID,
                observationRows().single { it["source_id"] == "1000001-kept" }["details"] as String,
            ) as MultiFloorRaidDetails
        assertEquals(BossAttackType.PIERCE, raid.attackType)
        val entry =
            ScheduleJson.read(
                ScheduleKind.TIME_ATTACK,
                dsl.fetchValue("select details::text from schedule_entries") as String,
            ) as TimeAttackDetails
        assertEquals(BossAttackType.PIERCE, entry.attackType)
    }

    private fun raidsChanged(change: (String) -> String): (ByteArray) -> ByteArray =
        { raids ->
            val text = String(raids)
            val changed = change(text)
            check(changed != text) { "the raids fixture changed" }
            changed.toByteArray()
        }

    private fun laterAnd(vararg changes: (ByteArray) -> ByteArray): SchaleDbSource =
        SchaleDbSource {
            val files = SchaleDbFixtures.files()
            files.copy(raids = changes.fold(files.raids) { raids, change -> change(raids) })
        }

    private fun jpOnlyRows() =
        dsl
            .selectFrom(JP_ONLY_TIME_ATTACKS)
            .orderBy(JP_ONLY_TIME_ATTACKS.TIME_ATTACK_ID)
            .fetch()
            .map { it.timeAttackId!! to ScheduleJson.read(ScheduleKind.TIME_ATTACK, it.details!!.data()) }

    @Test
    fun `observation rows of a kind the app does not know are skipped with a WARN`(output: CapturedOutput) {
        insertObservation("future_kind", """{"anything": true}""")
        insertObservation("event", """{"eventId": 1}""")

        val result = importerWith().run(ImportTrigger.COMMAND)

        assertEquals(ImportResult.EXIT_OK, result.exitCode, "the import reads past them")
        assertEquals(3, ScheduleObservations(dsl).read(Region.GLOBAL).size)
        assertEquals(8, dsl.fetchCount(SCHEDULE_OBSERVATIONS), "the rows are kept")
        assertTrue(
            output.all.lines().any {
                " WARN " in it && "has the kind \"future_kind\", which this app does not record; skipped" in it
            },
            "no WARN line for the unknown kind",
        )
        assertTrue(output.all.lines().any { " WARN " in it && "has the kind \"event\"" in it })
    }

    @Test
    fun `observation rows whose details do not read are skipped with an ERROR`(output: CapturedOutput) {
        insertObservation("pickup", """{"studentIds": [91002], "runType": "first", "note": "x"}""")

        assertEquals(emptyList(), ScheduleObservations(dsl).read(Region.GLOBAL))
        assertErrorLine(output, "skipped: unreadable pickup details")
    }

    private fun insertObservation(
        kind: String,
        details: String,
        region: String = "global",
        sourceId: String = "1",
    ) {
        dsl.execute(
            "insert into schedule_observations (region, kind, source_id, starts_at, ends_at, details, observed_at) " +
                "values (?, ?, ?, now() - interval '1 day', now(), cast(? as jsonb), now())",
            region,
            kind,
            sourceId,
            details,
        )
    }

    private fun assertErrorLine(
        output: CapturedOutput,
        text: String,
    ) {
        assertTrue(output.all.lines().any { " ERROR " in it && text in it }, "no ERROR line with \"$text\"")
    }

    private fun gameEvent(
        eventId: Int,
        runType: String,
    ): GameEventsRecord =
        dsl
            .selectFrom(GAME_EVENTS)
            .where(GAME_EVENTS.EVENT_ID.eq(eventId), GAME_EVENTS.RUN_TYPE.eq(runType))
            .fetchSingle()

    private fun gameEvents() =
        dsl
            .selectFrom(GAME_EVENTS)
            .orderBy(GAME_EVENTS.EVENT_ID, GAME_EVENTS.RUN_TYPE)
            .fetch()
            .intoMaps()

    /**
     * Runs [block] with `game_events` renamed, so that the schedule part (T3) fails while the base
     * data (T2, which never touches that table) goes on. The name is restored in any case; the
     * table lives in this test run's own schema.
     */
    private fun <T> withGameEventsHidden(block: () -> T): T {
        dsl.execute("alter table game_events rename to game_events_hidden")
        try {
            return block()
        } finally {
            dsl.execute("alter table game_events_hidden rename to game_events")
        }
    }

    private fun lastRun() =
        dsl
            .selectFrom(IMPORT_RUNS)
            .orderBy(IMPORT_RUNS.ID.desc())
            .limit(1)
            .fetchSingle()

    /** A row without the columns that say which run wrote it. */
    private fun withoutRunFields(row: Map<String, Any?>): Map<String, Any?> =
        row - setOf("id", "observed_at", "created_at", "updated_at")

    private fun observationRows() =
        dsl
            .selectFrom(SCHEDULE_OBSERVATIONS)
            .orderBy(SCHEDULE_OBSERVATIONS.ID)
            .fetch()
            .map { it.intoMap().minus("details") + ("details" to it.details!!.data()) }
}

/** The start of the success summary line, as the alarm's log metric filter matches it. */
private const val SUCCESS_LINE = "Base data import succeeded (run "
