package mollu.archive.basedata.images

import mollu.archive.assets.UiIconKind
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Configuration
import org.springframework.util.unit.DataSize
import java.time.Duration

/**
 * Settings of the terrain and type icon copy, `mollu.ui-icons.*` (step 11d). The copy runs inside
 * the `copy-student-icons` command, after the student icons, so production runs it in the same unit.
 * The rules are the student icons': the allowed host of `mollu.import.schaledb.base-url`, a pause
 * between requests, and a stop when block signals come [maxConsecutiveFailures] times in a row. That
 * is 1 here: there are five pictures, so the first 403, 429, 5xx, timeout or connection error stops.
 *
 * As environment variables: `MOLLU_UIICONS_SOURCE`, `MOLLU_UIICONS_ALL`.
 */
@ConfigurationProperties("mollu.ui-icons")
data class UiIconsProperties(
    /**
     * Empty: each row's `source_url` over HTTP. `file:<folder>`: files saved by hand in the local
     * store's layout (`<folder>/ui/terrain/street-<hash>.png`), read without the internet.
     */
    val source: String? = null,
    /** Fetch every icon with a source again, not only those without a current copy. */
    val all: Boolean = false,
    val maxConsecutiveFailures: Int = 1,
    val http: Http = Http(),
) {
    data class Http(
        val connectTimeout: Duration = Duration.ofSeconds(10),
        val readTimeout: Duration = Duration.ofSeconds(30),
        /** The largest picture accepted. Also checked for files. */
        val maxBytes: DataSize = UiIconKind.MAX_BYTES,
        /** The pause between two requests. 0 in tests. */
        val delay: Duration = Duration.ofMillis(300),
    ) {
        init {
            require(maxBytes.toBytes() > 0) { "mollu.ui-icons.http.max-bytes must be more than 0" }
            require(!delay.isNegative) { "mollu.ui-icons.http.delay must not be negative" }
        }
    }

    init {
        require(maxConsecutiveFailures >= 1) { "mollu.ui-icons.max-consecutive-failures must be 1 or more" }
    }

    fun copySettings() =
        CopySettings(
            name = "mollu.ui-icons",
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
@EnableConfigurationProperties(UiIconsProperties::class)
class UiIconsConfiguration
