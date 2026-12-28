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
}
