package mollu.archive.basedata

import mollu.archive.basedata.schaledb.OptionalFile
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.jooq.tables.references.EVENT_STAGES
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import org.junit.jupiter.api.Test
import org.postgresql.util.PSQLException
import java.time.OffsetDateTime
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/** `event_stages` from `events.min.json` `Stages` (spec 7, 11.1 "Exception: event stage names"). */
class EventStageImportTest : BaseDataDbTest() {
    private fun events(stages: String) =
        SchaleDbSource {
            val events = String((SchaleDbFixtures.files().events as OptionalFile.Read).bytes)
            val old = Regex("\"Stages\": \\{.*?\\n  \\},", RegexOption.DOT_MATCHES_ALL)
            SchaleDbFixtures.files(events = SchaleDbFixtures.text(events.replace(old, "\"Stages\": $stages,")))
        }

    private fun stored() =
        dsl
            .selectFrom(EVENT_STAGES)
            .orderBy(EVENT_STAGES.STAGE_ID)
            .fetch()
            .map {
                "${it.stageId} ${it.eventId} ${it.kind} ${it.number} ${it.name} ${it.level} ${it.terrain} " +
                    "${it.armorTypes!!.joinToString("+")} ${it.starCondition?.joinToString(",")} " +
                    "${it.challengeSeconds} ${it.challengeTurns}"
            }

    private fun hideNames() {
        dsl
            .insertInto(OPERATION_FLAGS)
            .set(OPERATION_FLAGS.FLAG, GAME_TEXT_HIDDEN)
            .set(OPERATION_FLAGS.SCOPE, EVENT_STAGES_SCOPE)
            .set(OPERATION_FLAGS.SET_AT, OffsetDateTime.now())
            .execute()
    }

    private val fixture =
        listOf(
            "9010101 901 quest 1 가짜 퀘스트 하나 23 outdoor light 120,1 75 null",
            "9010102 901 quest 2 가짜 퀘스트 둘 45 street heavy+light 6,5 360 3",
            "9010201 901 challenge 1 가짜 챌린지 50 indoor special 150,1 null null",
        )

    @Test
    fun `the import writes the fixture's 퀘스트 and 챌린지, StarCondition kept, and a second run changes nothing`() {
        val result = importerWith().run(ImportTrigger.COMMAND)

        assertEquals(ImportResult.EXIT_OK, result.exitCode)
        assertEquals(fixture, stored())
        assertEquals(ScheduleCounts(added = 3), result.details!!.schedule.eventStages)
        assertEquals(
            ScheduleCounts(unchanged = 3),
            importerWith()
                .run(ImportTrigger.COMMAND)
                .details!!
                .schedule.eventStages,
        )
    }

    @Test
    fun `a changed row is written, a row gone is deleted, and a row that does not read keeps its state`() {
        importerWith().run(ImportTrigger.COMMAND)

        val result =
            importerWith().run(
                ImportTrigger.COMMAND,
                events(
                    """{"9010101": {"Id": 9010101, "EventId": 901, "Difficulty": 1, "Stage": 1, """ +
                        """"Name": "가짜 퀘스트 새 이름", "Level": 25, "Terrain": "Outdoor", """ +
                        """"ArmorTypes": ["LightArmor"], "StarCondition": [120, 1], """ +
                        """"ChallengeCondition": [["Time", 80]]}, """ +
                        """"9010201": {"Id": 9010201, "EventId": 901, "Difficulty": 2, "Stage": 1, """ +
                        """"Terrain": "Moon"}}""",
                ),
            )

        assertEquals(
            listOf(
                "9010101 901 quest 1 가짜 퀘스트 새 이름 25 outdoor light 120,1 80 null",
                fixture[2],
            ),
            stored(),
        )
        assertEquals(ScheduleCounts(changed = 1, failed = 1, removed = 1), result.details!!.schedule.eventStages)
    }

    @Test
    fun `with the event_stages flag on, no name is written and stored names are cleared`() {
        importerWith().run(ImportTrigger.COMMAND)
        hideNames()

        // Even a run that cannot read the events file clears them.
        importerWith().run(
            ImportTrigger.COMMAND,
            SchaleDbSource { SchaleDbFixtures.files(events = OptionalFile.Unavailable("test")) },
        )
        assertEquals(fixture.map { it.replace(Regex(" 가짜 [^0-9]+ "), " null ") }, stored())

        importerWith().run(ImportTrigger.COMMAND)
        assertEquals(fixture.map { it.replace(Regex(" 가짜 [^0-9]+ "), " null ") }, stored())

        dsl.deleteFrom(OPERATION_FLAGS).execute()
        importerWith().run(ImportTrigger.COMMAND)
        assertEquals(fixture, stored())
    }

    @Test
    fun `an EX label, a field row's area, Normal armour and an armour name with no code are stored`() {
        importerWith().run(
            ImportTrigger.COMMAND,
            events(
                """{"9010304": {"Id": 9010304, "EventId": 901, "Difficulty": 2, "Stage": "EX", "Level": 90, """ +
                    """"Terrain": "Indoor", "ArmorTypes": ["Normal", "LightArmor", "Paper"]}, """ +
                    """"9017301": {"Id": 9017301, "Field": true, "EventId": 901, "Difficulty": 2, "Area": 3, """ +
                    """"Level": 50, "Terrain": "Indoor", "ArmorTypes": []}}""",
            ),
        )

        assertEquals(
            listOf("9010304 null EX null normal+light Paper", "9017301 null null 3  "),
            dsl.selectFrom(EVENT_STAGES).orderBy(EVENT_STAGES.STAGE_ID).fetch().map {
                "${it.stageId} ${it.number} ${it.stageLabel} ${it.area} " +
                    "${it.armorTypes!!.joinToString("+")} ${it.otherArmor!!.joinToString("+")}"
            },
        )
    }

    @Test
    fun `V79 refuses a stage of level 0`() {
        val sql =
            "insert into event_stages (stage_id, event_id, kind, number, level, terrain, armor_types, other_armor, " +
                "updated_at) values (1, 1, 'quest', 1, 0, 'street', '{}', '{}', now())"
        val error = assertFailsWith<RuntimeException> { dsl.execute(sql) }
        val cause =
            generateSequence<Throwable>(error) { it.cause }
                .filterIsInstance<PSQLException>()
                .firstOrNull()
        assertEquals("event_stages_level_check", cause?.serverErrorMessage?.constraint)
    }
}
