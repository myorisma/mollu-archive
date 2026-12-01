package mollu.archive.basedata.images

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.boot.context.properties.bind.BindException
import org.springframework.boot.context.properties.bind.Binder
import org.springframework.boot.context.properties.source.ConfigurationPropertySources
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource
import org.springframework.core.env.SystemEnvironmentPropertySource
import org.springframework.util.unit.DataSize
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** `mollu.student-icons.*` binds and refuses wrong values when bound (plan step 4, section 14, test 3). */
class StudentIconsPropertiesTest {
    private fun bind(values: Map<String, String>): StudentIconsProperties =
        Binder(MapConfigurationPropertySource(values))
            .bindOrCreate("mollu.student-icons", StudentIconsProperties::class.java)

    private fun refused(
        values: Map<String, String>,
        expected: String,
    ) {
        val error = assertThrows<BindException>(values.toString()) { bind(values) }
        val messages = generateSequence(error as Throwable) { it.cause }.mapNotNull { it.message }.joinToString(" | ")
        assertTrue(expected in messages, messages)
    }

    @Test
    fun `the defaults are the planned ones`() {
        val defaults = bind(emptyMap())

        assertNull(defaults.source)
        assertFalse(defaults.all)
        assertEquals(5, defaults.maxConsecutiveFailures)
        assertEquals(Duration.ofSeconds(10), defaults.http.connectTimeout)
        assertEquals(Duration.ofSeconds(30), defaults.http.readTimeout)
        assertEquals(DataSize.ofMegabytes(1), defaults.http.maxBytes)
        assertEquals(Duration.ofMillis(300), defaults.http.delay)
        assertEquals(StudentIconsProperties(), defaults)
    }

    @Test
    fun `durations and sizes bind from text`() {
        val set =
            bind(
                mapOf(
                    "mollu.student-icons.source" to "file:C:/tmp/icons",
                    "mollu.student-icons.all" to "true",
                    "mollu.student-icons.max-consecutive-failures" to "1",
                    "mollu.student-icons.http.connect-timeout" to "10s",
                    "mollu.student-icons.http.read-timeout" to "200ms",
                    "mollu.student-icons.http.max-bytes" to "1MB",
                    "mollu.student-icons.http.delay" to "300ms",
                ),
            )

        assertEquals("file:C:/tmp/icons", set.source)
        assertTrue(set.all)
        assertEquals(1, set.maxConsecutiveFailures)
        assertEquals(Duration.ofSeconds(10), set.http.connectTimeout)
        assertEquals(Duration.ofMillis(200), set.http.readTimeout)
        assertEquals(DataSize.ofMegabytes(1), set.http.maxBytes)
        assertEquals(Duration.ofMillis(300), set.http.delay)
        assertEquals(Duration.ZERO, bind(mapOf("mollu.student-icons.http.delay" to "0")).http.delay)
        assertEquals(DataSize.ofKilobytes(4), bind(mapOf("mollu.student-icons.http.max-bytes" to "4KB")).http.maxBytes)
    }

    @Test
    fun `wrong limits are refused`() {
        refused(mapOf("mollu.student-icons.max-consecutive-failures" to "0"), "max-consecutive-failures")
        refused(mapOf("mollu.student-icons.max-consecutive-failures" to "-1"), "max-consecutive-failures")
        refused(mapOf("mollu.student-icons.http.delay" to "-1ms"), "delay")
        refused(mapOf("mollu.student-icons.http.max-bytes" to "0B"), "max-bytes")
    }

    @Test
    fun `environment variables in Spring's documented form bind`() {
        // Only a source named systemEnvironment gets the environment variable name mapping.
        val environment =
            SystemEnvironmentPropertySource(
                "systemEnvironment",
                mapOf<String, Any>(
                    "MOLLU_STUDENTICONS_SOURCE" to "file:/opt/mollu/import/2026-11-26/",
                    "MOLLU_STUDENTICONS_ALL" to "true",
                    "MOLLU_STUDENTICONS_MAXCONSECUTIVEFAILURES" to "3",
                    "MOLLU_STUDENTICONS_HTTP_READTIMEOUT" to "45s",
                ),
            )
        val bound =
            Binder(ConfigurationPropertySources.from(environment).filterNotNull())
                .bindOrCreate("mollu.student-icons", StudentIconsProperties::class.java)

        assertEquals("file:/opt/mollu/import/2026-11-26/", bound.source)
        assertTrue(bound.all)
        assertEquals(3, bound.maxConsecutiveFailures)
        assertEquals(Duration.ofSeconds(45), bound.http.readTimeout)
    }
}
