package mollu.archive.basedata

import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Configuration
import org.springframework.util.unit.DataSize
import java.time.Duration

/** Settings of the base data import, `mollu.import.*` (plan step 3, section 5). */
@ConfigurationProperties("mollu.import")
data class ImportProperties(
    /**
     * Where the SchaleDB files come from: `file:<folder>` or `classpath:<folder>`. Empty means
     * HTTP from [SchaleDb.baseUrl]. Read when a run starts ([mollu.archive.basedata.schaledb.SchaleDbSources]).
     */
    val source: String? = null,
    /** The corrections file, a Spring resource location. */
    val corrections: String = CorrectionsFile.DEFAULT_LOCATION,
    /** The boss gimmick file ([GimmickFile]), a Spring resource location. */
    val gimmicks: String = GimmickFile.DEFAULT_LOCATION,
    /** The student alias file ([StudentAliasFile]), a Spring resource location. */
    val studentAliases: String = StudentAliasFile.DEFAULT_LOCATION,
    /** The EX step tag file ([ExTagFile]), a Spring resource location. */
    val exTags: String = ExTagFile.DEFAULT_LOCATION,
    /** The face points of the boss pictures ([BossArtFile]), a Spring resource location. */
    val bossArt: String = BossArtFile.DEFAULT_LOCATION,
    /** The main story volume picture file ([MainStoryArtFile]), a Spring resource location. */
    val mainStoryArt: String = MainStoryArtFile.DEFAULT_LOCATION,
    val schaledb: SchaleDb = SchaleDb(),
    val http: Http = Http(),
) {
    data class SchaleDb(
        /** Also the base of each student's image source address. */
        val baseUrl: String = "https://schaledb.com",
    )

    /** The HTTP source ([mollu.archive.basedata.schaledb.HttpSchaleDbSource]). No retries. */
    data class Http(
        val connectTimeout: Duration = Duration.ofSeconds(10),
        /** How long one response may take. */
        val readTimeout: Duration = Duration.ofSeconds(60),
        /** The largest file accepted; a larger one fails the run. */
        val maxBytes: DataSize = DataSize.ofMegabytes(32),
    )
}

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ImportProperties::class)
class ImportConfiguration
