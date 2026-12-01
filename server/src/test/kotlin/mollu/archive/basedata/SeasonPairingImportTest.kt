package mollu.archive.basedata

import mollu.archive.jooq.tables.references.BASE_DATA_CORRECTIONS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.TACTICS
import org.jooq.JSON
import org.junit.jupiter.api.Test
import org.postgresql.util.PSQLException
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertNull

/**
 * The import pairs the seasons (spec 5 "시즌", 6.2 `seasons`; step 11c) against the test database.
 * `variants/raids-season-pairs.min.json` is the fixture with more seasons: Japanese total assault
 * 6 and 7 (displays 4, 5) pair with global 1 and 2, Japanese grand assault 3 with global 3. The
 * rest do not: global total assault 3 has another terrain, 4 started before its Japanese number,
 * 5 is BETA, and global grand assault 4 lacks an armor type.
 */
class SeasonPairingImportTest : BaseDataDbTest() {
    private val pairs = variant(raids = "raids-season-pairs.min.json")

    @Test
    fun `the rule pairs the seasons, and a second run changes nothing`() {
        val first = importerWith().run(ImportTrigger.COMMAND, pairs)

        assertEquals(ImportStatus.SUCCEEDED, first.status)
        assertEquals(
            mapOf(
                "global/total_assault/1" to "jp/total_assault/6",
                "global/total_assault/2" to "jp/total_assault/7",
                "global/grand_assault/3" to "jp/grand_assault/3",
            ),
            partners(),
        )
        assertEquals(SeasonPairCounts(paired = 3, changed = 3, tacticsMoved = 0), first.details!!.seasonPairs)

        val second = importerWith().run(ImportTrigger.COMMAND, pairs)
        assertEquals(SeasonPairCounts(paired = 3, changed = 0, tacticsMoved = 0), second.details!!.seasonPairs)
    }

    @Test
    fun `a correction unpairs a row or pairs it against the numbers`() {
        insertCorrection("global/total_assault/1", "null")
        // Global 3 is alpha on the street, as Japanese total assault 4 (display 2) is.
        insertCorrection("global/total_assault/3", "\"jp/total_assault/4\"")

        val result = importerWith().run(ImportTrigger.COMMAND, pairs)

        assertEquals(ImportStatus.SUCCEEDED, result.status)
        assertEquals(
            mapOf(
                "global/total_assault/2" to "jp/total_assault/7",
                "global/total_assault/3" to "jp/total_assault/4",
                "global/grand_assault/3" to "jp/grand_assault/3",
            ),
            partners(),
        )
        assertEquals(emptyList(), result.details!!.failures)
    }

    @Test
    fun `a corrected pair of another boss or of no season stops the run and changes nothing`() {
        importerWith().run(ImportTrigger.COMMAND, pairs)
        val before = partners()

        // Japanese total assault 5 is charlie.
        insertCorrection("global/total_assault/1", "\"jp/total_assault/5\"")
        val boss = importerWith().run(ImportTrigger.COMMAND, pairs)
        assertEquals(ImportStatus.FAILED, boss.status)
        assertEquals(ImportResult.EXIT_FAILED, boss.exitCode)
        assertContains(boss.errorMessage!!, "pairedJpSeason names jp/total_assault/5, but the boss differs")
        assertEquals(before, partners())

        dsl.deleteFrom(BASE_DATA_CORRECTIONS).execute()
        insertCorrection("global/total_assault/1", "\"jp/total_assault/500\"")
        val none = importerWith().run(ImportTrigger.COMMAND, pairs)
        assertEquals(ImportStatus.FAILED, none.status)
        assertContains(none.errorMessage!!, "which is no season")
        assertEquals(before, partners())
    }

    @Test
    fun `a correction that is no Japanese key fails alone and the rule pairs the row`() {
        insertCorrection("global/total_assault/1", "\"global/total_assault/2\"")

        val result = importerWith().run(ImportTrigger.COMMAND, pairs)

        assertEquals(ImportStatus.SUCCEEDED, result.status)
        val failure = result.details!!.failures.single()
        assertEquals(ImportFailureReason.INVALID_CORRECTION.code, failure.reason)
        assertEquals("global/total_assault/1", failure.key)
        assertEquals("jp/total_assault/6", partners()["global/total_assault/1"])
    }

    @Test
    fun `a tactic on a row that stops representing its season moves, with its revision and time`() {
        // First the correction keeps global 1 apart, and a tactic is tagged with it.
        insertCorrection("global/total_assault/1", "null")
        importerWith().run(ImportTrigger.COMMAND, pairs)
        val global = seasonId("global", "total_assault", 1)
        val updatedAt = OffsetDateTime.of(2026, 11, 1, 0, 0, 0, 0, ZoneOffset.UTC)
        val tactic = insertTactic(global, revision = 7, updatedAt = updatedAt)
        val untouched = insertTactic(seasonId("global", "total_assault", 3), revision = 2, updatedAt = updatedAt)

        // Without it the rule pairs global 1, and the Japanese row represents the season.
        dsl.deleteFrom(BASE_DATA_CORRECTIONS).execute()
        val result = importerWith().run(ImportTrigger.COMMAND, pairs)

        assertEquals(SeasonPairCounts(paired = 3, changed = 1, tacticsMoved = 1), result.details!!.seasonPairs)
        val moved = dsl.selectFrom(TACTICS).where(TACTICS.ID.eq(tactic)).fetchSingle()
        assertEquals(seasonId("jp", "total_assault", 6), moved.seasonId)
        assertEquals(7, moved.revision)
        assertEquals(updatedAt.toInstant(), moved.updatedAt!!.toInstant())
        val kept = dsl.selectFrom(TACTICS).where(TACTICS.ID.eq(untouched)).fetchSingle()
        assertEquals(seasonId("global", "total_assault", 3), kept.seasonId, "an unpaired global row represents itself")
        assertEquals(2, kept.revision)
    }

    @Test
    fun `the table takes a partner only on a global row, and one global row per Japanese row`() {
        importerWith().run(ImportTrigger.COMMAND, pairs)
        val jp = seasonId("jp", "total_assault", 1)

        assertRejectedBy("seasons_jp_season_region_check") { setPartner(seasonId("jp", "total_assault", 2), jp) }
        assertRejectedBy("seasons_jp_season_key") {
            setPartner(seasonId("global", "total_assault", 3), seasonId("jp", "total_assault", 6))
        }
        val global = seasonId("global", "total_assault", 3)
        assertRejectedBy("seasons_jp_season_self_check") { setPartner(global, global) }
        assertNull(
            dsl
                .selectFrom(SEASONS)
                .where(SEASONS.ID.eq(jp))
                .fetchSingle()
                .jpSeasonId,
        )
    }

    // -----------------------------------------------------------------------------------------

    private fun assertRejectedBy(
        constraint: String,
        statement: () -> Unit,
    ) {
        val error = assertFails(statement)
        val server =
            generateSequence(error) { it.cause }
                .filterIsInstance<PSQLException>()
                .firstNotNullOfOrNull { it.serverErrorMessage }
                ?: throw AssertionError("Not an error from PostgreSQL", error)
        assertEquals(constraint, server.constraint)
    }

    /** Global season key to its partner's key. */
    private fun partners(): Map<String, String> {
        val rows = dsl.selectFrom(SEASONS).fetch()
        val keys = rows.associate { it.id!! to "${it.region}/${it.content}/${it.externalId}" }
        return rows
            .filter { it.jpSeasonId != null }
            .associate { keys.getValue(it.id!!) to keys.getValue(it.jpSeasonId!!) }
    }

    private fun seasonId(
        region: String,
        content: String,
        externalId: Int,
    ): Long =
        dsl
            .select(SEASONS.ID)
            .from(SEASONS)
            .where(SEASONS.REGION.eq(region), SEASONS.CONTENT.eq(content), SEASONS.EXTERNAL_ID.eq(externalId))
            .fetchSingle()
            .value1()!!

    private fun setPartner(
        id: Long,
        jpId: Long,
    ) {
        dsl
            .update(SEASONS)
            .set(SEASONS.JP_SEASON_ID, jpId)
            .where(SEASONS.ID.eq(id))
            .execute()
    }

    private fun insertCorrection(
        key: String,
        jsonValue: String,
    ) {
        dsl.execute(
            "insert into base_data_corrections " +
                "(entity, entity_key, field, corrected_value, origin, note, updated_at) " +
                "values ('season', ?, 'pairedJpSeason', cast(? as jsonb), 'admin', 'test', now())",
            key,
            jsonValue,
        )
    }

    private var tactics = 0

    /** A tactic of alpha's total assault on the street or outdoors, as the season is; the boss is alpha's. */
    private fun insertTactic(
        seasonId: Long,
        revision: Long,
        updatedAt: OffsetDateTime,
    ): Long {
        val author =
            dsl
                .resultQuery(
                    "insert into users (display_name, role, created_at, terms_version, terms_agreed_at) " +
                        "values ('작성자', 'member', now(), 1, now()) returning id",
                ).fetchSingle()
                .get(0, Long::class.java)
        val season = dsl.selectFrom(SEASONS).where(SEASONS.ID.eq(seasonId)).fetchSingle()
        return dsl
            .insertInto(TACTICS)
            .set(TACTICS.PUBLIC_ID, "pairing-tactic-${tactics++}")
            .set(TACTICS.AUTHOR_ID, author)
            .set(TACTICS.TITLE, "제목")
            .set(TACTICS.DESCRIPTION, "")
            .set(TACTICS.BOSS_KEY, season.bossKey)
            .set(TACTICS.CONTENT, season.content)
            .set(TACTICS.TERRAIN, season.terrain)
            .set(TACTICS.ARMOR_TYPE, "heavy")
            .set(TACTICS.DIFFICULTY, "insane")
            .set(TACTICS.SEASON_ID, seasonId)
            .set(TACTICS.VISIBILITY, "private")
            .set(TACTICS.IS_FORK, false)
            .set(TACTICS.DOCUMENT, JSON.valueOf("""{"schemaVersion":1}"""))
            .set(TACTICS.DOCUMENT_SCHEMA_VERSION, 1)
            .set(TACTICS.REVISION, revision)
            .set(TACTICS.CREATED_AT, updatedAt)
            .set(TACTICS.UPDATED_AT, updatedAt)
            .returningResult(TACTICS.ID)
            .fetchSingle()
            .value1()!!
    }
}
