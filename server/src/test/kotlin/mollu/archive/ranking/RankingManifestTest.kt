package mollu.archive.ranking

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/** The manifest's `databases.<REGION>` list (plan 2, 5), a small made-up manifest only. */
class RankingManifestTest {
    private val manifest =
        """
        {"schema_version": 2, "calendar": {"JP": [{"season": "S99"}]},
         "databases": {"JP": [
           {"label": "Test: A", "internal": "Chesed_Indoor", "season": "S1", "date": "20221207", "max_difficulty": "Insane",
            "terrain": "Indoor", "type": "Total Assault", "source": "herdatasam", "db": "JP/20221207.db",
            "unfiltered_runs": "JP/20221207_unfiltered_runs.parquet", "something_new": {"x": 1}},
           {"label": "Test: B", "internal": "Kaitenger_Street", "date": "20261216", "terrain": "Indoor,Street",
            "armors": ["Light", "Elastic", "Special"], "difficulty": ["Torment", "VeryHard", "Insane"], "season": "S2",
            "type": "Grand Assault", "source": "plana", "db": "JP/20261216.db", "unfiltered_runs": "JP/20261216_unfiltered_runs.parquet",
            "start_at": "2026-12-16T11:00:00+09:00"},
           {"internal": "X", "season": "S3", "date": "20270101", "terrain": "Street", "type": "Joint Firing Drill",
            "source": "plana", "db": "a", "unfiltered_runs": "b"},
           {"internal": "X", "season": "S4", "date": "20270101", "terrain": "Street", "type": "Grand Assault",
            "armors": ["Light"], "difficulty": [], "source": "plana", "db": "a", "unfiltered_runs": "b"}
         ], "EU": [{"season": "S9"}]}}
        """.trimIndent().toByteArray()

    @Test
    fun `entries are read from databases, unknown keys ignored`() {
        val read = RankingManifest.read(manifest, "JP")
        val (total, grand) = read.raids
        assertEquals(Content.TOTAL_ASSAULT, total.content)
        assertEquals(LocalDate.of(2022, 12, 7), total.date)
        assertEquals("Chesed_Indoor", total.internal)
        assertEquals(setOf(Terrain.INDOOR), total.terrains)
        assertEquals("JP/20221207_unfiltered_runs.parquet", total.runsPath)
        assertEquals(
            1,
            total.entry
                .get("something_new")
                .get("x")
                .intValue(),
        )
        assertEquals(emptyMap(), total.topDifficulties)
        assertEquals(Content.GRAND_ASSAULT, grand.content)
        assertEquals(setOf(Terrain.INDOOR, Terrain.STREET), grand.terrains)
        assertEquals(
            mapOf(
                ArmorType.LIGHT to Difficulty.TORMENT,
                ArmorType.ELASTIC to Difficulty.VERY_HARD,
                ArmorType.SPECIAL to Difficulty.INSANE,
            ),
            grand.topDifficulties,
        )
    }

    @Test
    fun `an unknown type or a broken list is refused with the reason`() {
        val refused = RankingManifest.read(manifest, "JP").refused
        assertEquals(
            listOf("JP[2] (S3 20270101): unknown type 'Joint Firing Drill'", "JP[3] (S4 20270101): no difficulty list"),
            refused,
        )
    }

    @Test
    fun `a region that is not there is an error`() {
        assertFailsWith<IllegalArgumentException> { RankingManifest.read(manifest, "KR") }
    }

    private fun entry(
        date: String,
        db: String = "JP/$date.db",
        runs: String = "JP/${date}_unfiltered_runs.parquet",
        season: String = "S1",
    ) = """{"internal": "Chesed_Indoor", "season": "$season", "date": "$date", "terrain": "Indoor",
        |"type": "Total Assault", "source": "plana", "db": "$db", "unfiltered_runs": "$runs"}
        """.trimMargin()

    private fun read(vararg entries: String) =
        RankingManifest.read("""{"databases": {"JP": [${entries.joinToString()}]}}""".toByteArray(), "JP")

    @Test
    fun `a file path other than the region's files of the entry's date is refused`() {
        val read =
            read(
                entry("20221207", db = "../../x"),
                entry("20221208", db = "https://other.host/x"),
                entry("20221209", runs = "../../x"),
                entry("20221210", db = "EU/20221210.db"),
                entry("20221211"),
                entry("20221212", db = "JP/20221213.db"),
            )
        assertEquals(
            listOf(
                "JP[0] (S1 20221207): db '../../x' is not JP/20221207.db",
                "JP[1] (S1 20221208): db 'https://other.host/x' is not JP/20221208.db",
                "JP[2] (S1 20221209): unfiltered_runs '../../x' is not JP/20221209_unfiltered_runs.parquet",
                "JP[3] (S1 20221210): db 'EU/20221210.db' is not JP/20221210.db",
                "JP[5] (S1 20221212): db 'JP/20221213.db' is not JP/20221212.db",
            ),
            read.refused,
        )
        assertEquals(listOf("JP/20221211.db"), read.raids.map { it.dbPath })
    }

    @Test
    fun `a 대결전 entry naming one armour type twice is refused`() {
        val twice =
            entry("20261216")
                .replace("Total Assault", "Grand Assault")
                .replace(
                    "\"source\"",
                    "\"armors\": [\"Light\", \"light\"], \"difficulty\": [\"Insane\", \"Torment\"], \"source\"",
                )
        assertEquals(listOf("JP[0] (S1 20261216): armors names a type twice"), read(twice).refused)
    }

    @Test
    fun `two entries for one raid are both left out`() {
        val read = read(entry("20221207"), entry("20221207", season = "S2"), entry("20221214"))
        assertEquals(listOf(LocalDate.of(2022, 12, 14)), read.raids.map { it.date })
        assertEquals(
            listOf(
                "JP[0] (S1 20221207): another entry has the same type and date",
                "JP[1] (S2 20221207): another entry has the same type and date",
            ),
            read.refused,
        )
    }

    @Test
    fun `outside text in a log line has no control characters and is cut`() {
        assertEquals("ab", RankingManifest.outside("a\nb\u001b"))
        assertEquals("x".repeat(80) + "…", RankingManifest.outside("x".repeat(500)))
        assertEquals("", RankingManifest.outside(null))
        assertEquals(
            listOf("JP[0] (S1 20221207): unknown source 'ab'"),
            read(entry("20221207").replace("plana", "a\\nb")).refused,
        )
    }
}
