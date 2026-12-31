package mollu.archive.ranking

import mollu.archive.basedata.Content
import mollu.archive.basedata.Terrain
import java.time.LocalDate

/** One of our Japanese `seasons` rows, as matching needs it. */
data class JapanSeason(
    val id: Long,
    val content: Content,
    /** `seasons.season_display`: `43` or `BETA`. */
    val display: String,
    val bossKey: String,
    val terrain: Terrain,
    /** The start day in Japan. */
    val startDay: LocalDate,
)

/**
 * Matching a manifest raid with our season (japan ranking stats plan 5): by kind and Japanese start
 * day, then number, boss and terrain as checks. No guess: anything else is a refusal.
 */
object RankingSeasons {
    /**
     * The manifest's boss names (`internal` without its terrain) to our `bosses.key`. A new boss is
     * added here by hand; until then its raids are refused.
     */
    val BOSSES: Map<String, String> =
        mapOf(
            "Binah" to "binah",
            "Chesed" to "chesed",
            "HOD" to "hod",
            "ShiroKuro" to "shirokuro",
            "Hieronymus" to "hieronymus",
            "Kaitenger" to "kaiten",
            "Perorozilla" to "perorodzilla",
            "Goz" to "goz",
            "HoverCraft" to "hovercraft",
            "EN0005" to "gregorius",
            "EN0006" to "kurokage",
            "EN0010" to "geburah",
            "EN0013" to "yesod",
            "EN0022" to "drumbarka",
            "EN0023" to "nightmare",
        )

    private val TERRAIN_SUFFIX = Regex("_(Street|Outdoor|Indoor)$")
    private val NUMBER = Regex("""S(\d+)""")

    /** The two 대결전 betas, each by its own start day (plan 5). */
    private val BETAS = mapOf("B1" to LocalDate.of(2023, 6, 28), "B2" to LocalDate.of(2023, 7, 12))

    fun match(
        raid: ManifestRaid,
        seasons: List<JapanSeason>,
    ): JapanSeason {
        val found = seasons.filter { it.content == raid.content && it.startDay == raid.date }
        val season = found.singleOrNull() ?: throw RaidRefusedException("${found.size} seasons start on ${raid.date}")
        val number =
            when {
                raid.season in BETAS -> "BETA".takeIf { BETAS[raid.season] == raid.date }
                else -> NUMBER.matchEntire(raid.season)?.groupValues?.get(1)
            }
        if (number != season.display) {
            throw RaidRefusedException("number ${RankingManifest.outside(raid.season)} is not our ${season.display}")
        }
        val name = raid.internal.replace(TERRAIN_SUFFIX, "")
        val boss =
            BOSSES[name] ?: throw RaidRefusedException("boss '${RankingManifest.outside(name)}' is not in the name map")
        if (boss != season.bossKey) {
            throw RaidRefusedException("boss '${RankingManifest.outside(name)}' is not our ${season.bossKey}")
        }
        if (season.terrain !in raid.terrains) {
            throw RaidRefusedException("terrain ${raid.terrains} has not our ${season.terrain.code}")
        }
        return season
    }

    /**
     * The last platinum rank in Japan (plan 6, from official notices): by kind and start day. Every
     * one of the 95 raids has one.
     */
    fun platinumRank(
        content: Content,
        startDay: LocalDate,
    ): Int =
        when (content) {
            Content.TOTAL_ASSAULT -> {
                when {
                    startDay < LocalDate.of(2023, 3, 1) -> 10_000
                    startDay < LocalDate.of(2023, 8, 30) -> 15_000
                    else -> 20_000
                }
            }

            Content.GRAND_ASSAULT -> {
                if (startDay < LocalDate.of(2023, 9, 13)) 15_000 else 20_000
            }
        }
}

/** The raid is not stored; the message says why (plan 4: kept with its reason). */
open class RaidRefusedException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)

/** Refused only because our student table lacks [ids]: fetched again once it has them all (plan 4). */
class UnknownStudentsException(
    message: String,
    val ids: List<Int>,
) : RaidRefusedException(message)

/** A failure on our side (a time or memory limit, the network), not the raid's: tried again next run. */
open class RankingRunException(
    message: String,
    cause: Throwable? = null,
    /**
     * A failure that counts towards the raid's three (plan 4): a body past its deadline while it comes
     * in, a DuckDB time or memory limit, an encoding we do not know. No connection, no answer in time
     * and a 5xx do not count: they are tried again every night.
     */
    val counts: Boolean = false,
) : RuntimeException(message, cause)

/** A planned stop of the run (its memory floor): not a failure of the run, so no ERROR line. */
class RankingStopException(
    message: String,
) : RuntimeException(message)

/** A 403 or 429 from the source: the run ends at once (a 403 also keeps the raid as refused). */
class SourceStopException(
    message: String,
    val status: Int,
) : RankingRunException(message)
