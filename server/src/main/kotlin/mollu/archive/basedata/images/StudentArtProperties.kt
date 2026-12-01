package mollu.archive.basedata.images

import mollu.archive.assets.StudentArtKind
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Configuration
import org.springframework.util.unit.DataSize
import java.time.Duration

/**
 * Settings of the student art copy (upper-body and full-body pictures), `mollu.student-art.*` (plan
 * step 4b, section 4.2). Only the `copy-student-art` command uses them. Apart from [kind] they mean
 * what [StudentIconsProperties] means, with the same defaults.
 *
 * These are bound in every context (the web app and the other commands too), so nothing here may
 * require [kind]: the command checks it when it runs.
 *
 * As environment variables (Spring's documented form): `MOLLU_STUDENTART_KIND`,
 * `MOLLU_STUDENTART_SOURCE`, `MOLLU_STUDENTART_ALL`.
 */
@ConfigurationProperties("mollu.student-art")
data class StudentArtProperties(
    /** `collection` or `portrait`: one run copies one kind. Text, so that binding never fails. */
    val kind: String? = null,
    /**
     * Empty: HTTP, from `mollu.import.schaledb.base-url` and the student ID. `file:<folder>`: files
     * saved by hand in the local store's layout (`<folder>/students/{kind}/{id}-<hash>.webp`).
     */
    val source: String? = null,
    /** Fetch every student of the target again, not only those without a current copy. */
    val all: Boolean = false,
    /** Block signals (403, 429, 5xx, timeout, connection error) in a row that stop the run. */
    val maxConsecutiveFailures: Int = 5,
    val http: Http = Http(),
) {
    data class Http(
        val connectTimeout: Duration = Duration.ofSeconds(10),
        /** How long one picture may take. */
        val readTimeout: Duration = Duration.ofSeconds(30),
        /** The largest picture accepted (full-body pictures measured about 155 KB). */
        val maxBytes: DataSize = DataSize.ofMegabytes(1),
        /** The pause between two requests. 0 in tests. */
        val delay: Duration = Duration.ofMillis(300),
    ) {
        init {
            require(maxBytes.toBytes() > 0) { "mollu.student-art.http.max-bytes must be more than 0" }
            require(!delay.isNegative) { "mollu.student-art.http.delay must not be negative" }
        }
    }

    init {
        require(maxConsecutiveFailures >= 1) { "mollu.student-art.max-consecutive-failures must be 1 or more" }
    }

    /** The kind this command run copies, or null when [kind] is empty, `icon` or anything else. */
    fun artKind(): StudentArtKind? =
        StudentArtKind.entries.firstOrNull { it != StudentArtKind.ICON && it.value == kind?.trim() }

    fun copySettings() =
        CopySettings(
            name = "mollu.student-art",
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
@EnableConfigurationProperties(StudentArtProperties::class)
class StudentArtConfiguration

/** What one copy run reads of its settings, `mollu.student-icons.*` or `mollu.student-art.*`. */
data class CopySettings(
    /** The settings' name, for messages. */
    val name: String,
    val source: String?,
    val all: Boolean,
    val maxConsecutiveFailures: Int,
    val connectTimeout: Duration,
    val readTimeout: Duration,
    val maxBytes: DataSize,
    val delay: Duration,
)
