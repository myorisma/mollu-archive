package mollu.archive.basedata

import mollu.archive.basedata.schaledb.OptionalFile
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.basedata.schaledb.copy
import mollu.archive.jooq.tables.references.EVENT_BONUS_STUDENTS
import mollu.archive.jooq.tables.references.EVENT_CURRENCIES
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import java.time.OffsetDateTime
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** `event_currencies` and `event_bonus_students` from `items.min.json` (spec 6.2, S-events). */
@ExtendWith(OutputCaptureExtension::class)
class EventCurrencyImportTest : BaseDataDbTest() {
    private fun items(text: String) =
        SchaleDbSource { SchaleDbFixtures.files().copy(items = SchaleDbFixtures.text(text)) }

    private fun currencies() =
        dsl
            .select(EVENT_CURRENCIES.ITEM_ID, EVENT_CURRENCIES.EVENT_ID, EVENT_CURRENCIES.NAME)
            .from(EVENT_CURRENCIES)
            .orderBy(EVENT_CURRENCIES.ITEM_ID)
            .fetch()
            .map { "${it.value1()} ${it.value2()} ${it.value3()}" }

    private fun bonuses() =
        dsl
            .selectFrom(EVENT_BONUS_STUDENTS)
            .orderBy(
                EVENT_BONUS_STUDENTS.ITEM_ID,
                EVENT_BONUS_STUDENTS.LIST,
                EVENT_BONUS_STUDENTS.REGION,
                EVENT_BONUS_STUDENTS.STUDENT_ID,
            ).fetch()
            .map { "${it.itemId} ${it.list} ${it.region} ${it.studentId} ${it.bonusBp}" }

    private fun hideNames() {
        dsl
            .insertInto(OPERATION_FLAGS)
            .set(OPERATION_FLAGS.FLAG, GAME_TEXT_HIDDEN)
            .set(OPERATION_FLAGS.SCOPE, CURRENCIES_SCOPE)
            .set(OPERATION_FLAGS.SET_AT, OffsetDateTime.now())
            .execute()
    }

    @Test
    fun `the import writes the fixture's currencies, names and bonus students`() {
        val result = importerWith().run(ImportTrigger.COMMAND)

        assertEquals(ImportResult.EXIT_OK, result.exitCode)
        assertEquals(listOf("80001 901 가짜 재화 하나", "80002 902 가짜 재화 둘"), currencies())
        assertEquals(
            listOf(
                "80001 first global 91001 1500",
                "80001 first jp 91001 1500",
                "80001 first jp 91018 2000",
                "80002 first jp 91017 2000",
                "80002 first jp 91018 1000",
            ),
            bonuses(),
        )
        assertEquals(ScheduleCounts(added = 2), result.details!!.schedule.eventCurrencies)
        assertEquals(
            ScheduleCounts(unchanged = 2),
            importerWith()
                .run(ImportTrigger.COMMAND)
                .details!!
                .schedule.eventCurrencies,
        )
    }

    @Test
    fun `a run replaces the bonus rows, deletes a currency gone from the source and skips unknown students`(
        output: CapturedOutput,
    ) {
        importerWith().run(ImportTrigger.COMMAND)

        val result =
            importerWith().run(
                ImportTrigger.COMMAND,
                items(
                    """{"80002": {"Id": 80002, "Name": "가짜 재화 둘", "EventId": 902, """ +
                        """"EventBonus": {"Jp": [[91017, 500], [99999, 800]]}, "EventBonusRerun": {"Jp": [[91018, 700]]}}}""",
                ),
            )

        assertEquals(listOf("80002 902 가짜 재화 둘"), currencies())
        assertEquals(listOf("80002 first jp 91017 500", "80002 rerun jp 91018 700"), bonuses())
        assertEquals(ScheduleCounts(changed = 1, removed = 1), result.details!!.schedule.eventCurrencies)
        assertTrue(output.all.lines().any { " WARN " in it && "99999" in it }, "an unknown student is a WARN line")
    }

    @Test
    fun `more bonus rows than one insert takes are all written`() {
        val pairs = "[[91001, 100], [91017, 200], [91018, 300]]"
        val json =
            (1..120).joinToString(", ", "{", "}") { id ->
                """"$id": {"Id": $id, "EventId": 901, "EventBonus": {"Global": $pairs, "Jp": $pairs}, """ +
                    """"EventBonusRerun": {"Jp": $pairs}}"""
            }

        importerWith().run(ImportTrigger.COMMAND, items(json))

        // 120 currencies x 3 lists x 3 students: past the 1,000 rows of one statement.
        assertEquals(1080, bonuses().size)
    }

    @Test
    fun `an items file that cannot be read keeps the rows and leaves an ERROR line`(output: CapturedOutput) {
        importerWith().run(ImportTrigger.COMMAND)
        val before = currencies() to bonuses()

        val unavailable =
            importerWith().run(
                ImportTrigger.COMMAND,
                SchaleDbSource { SchaleDbFixtures.files().copy(items = OptionalFile.Unavailable("test")) },
            )
        val noBonus = importerWith().run(ImportTrigger.COMMAND, items("""{"1": {"Id": 1, "Name": "가짜 재료"}}"""))

        assertEquals(ImportResult.EXIT_ATTENTION, unavailable.exitCode)
        assertEquals(ImportResult.EXIT_ATTENTION, noBonus.exitCode)
        assertEquals(before, currencies() to bonuses(), "the stored rows are kept")
        assertTrue(output.all.lines().any { " ERROR " in it && "event_currency" in it })
    }

    @Test
    fun `with the currencies flag on, no name is written and stored names are cleared`() {
        importerWith().run(ImportTrigger.COMMAND)
        hideNames()

        // Even a run that cannot read the items file clears them.
        importerWith().run(
            ImportTrigger.COMMAND,
            SchaleDbSource { SchaleDbFixtures.files().copy(items = OptionalFile.Unavailable("test")) },
        )
        assertEquals(listOf("80001 901 null", "80002 902 null"), currencies())

        importerWith().run(ImportTrigger.COMMAND)
        assertEquals(listOf("80001 901 null", "80002 902 null"), currencies())
        assertEquals(5, bonuses().size, "the bonus lists are not game text")

        dsl.deleteFrom(OPERATION_FLAGS).execute()
        importerWith().run(ImportTrigger.COMMAND)
        assertEquals(listOf("80001 901 가짜 재화 하나", "80002 902 가짜 재화 둘"), currencies())
    }
}
