package mollu.archive.basedata.images

import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Configuration
import org.springframework.util.unit.DataSize
import java.time.Duration

/**
 * Settings of the student icon copy, `mollu.student-icons.*` (plan step 4, section 9). Only the
 * `copy-student-icons` command uses them; a later kind of asset gets its own `mollu.<kind>.*`
 * (the upper-body and full-body pictures: [StudentArtProperties]).
 * The source host is not set here: an icon is fetched only from the scheme, host and port of
 * `mollu.import.schaledb.base-url`.
 *
 * As environment variables (Spring's documented form): `MOLLU_STUDENTICONS_SOURCE`,
 * `MOLLU_STUDENTICONS_ALL`.
 */
@ConfigurationProperties("mollu.student-icons")
data class StudentIconsProperties(
    /**
     * Empty: each student's `image_source_url` over HTTP. `file:<folder>`: files saved by hand in
     * the local store's layout (`<folder>/students/icon/{id}-<hash>.webp`), read without the
     * internet. Checked when a run starts, like `mollu.import.source`.
     */
    val source: String? = null,
    /** Fetch every student with a source again, not only those without a current copy. */
    val all: Boolean = false,
    /** Block signals (403, 429, 5xx, timeout, connection error) in a row that stop the run. */
    val maxConsecutiveFailures: Int = 5,
    val http: Http = Http(),
) {
    data class Http(
        val connectTimeout: Duration = Duration.ofSeconds(10),
        /** How long one picture may take. */
        val readTimeout: Duration = Duration.ofSeconds(30),
        /** The largest picture accepted (icons measured about 10 KB). Also checked for files. */
        val maxBytes: DataSize = DataSize.ofMegabytes(1),
        /** The pause between two requests. 0 in tests. */
        val delay: Duration = Duration.ofMillis(300),
    ) {
        init {
            require(maxBytes.toBytes() > 0) { "mollu.student-icons.http.max-bytes must be more than 0" }
            require(!delay.isNegative) { "mollu.student-icons.http.delay must not be negative" }
        }
    }

    init {
        require(maxConsecutiveFailures >= 1) { "mollu.student-icons.max-consecutive-failures must be 1 or more" }
    }

    fun copySettings() =
        CopySettings(
            name = "mollu.student-icons",
            source = source,
            all = all,
            maxConsecutiveFailures = maxConsecutiveFailures,
            connectTimeout = http.connectTimeout,
            readTimeout = http.readTimeout,
            maxBytes = http.maxBytes,
            delay = http.delay,
        )
}

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(StudentIconsProperties::class)
class StudentIconsConfiguration
