package mollu.archive.basedata.images

import mollu.archive.assets.StudentArtKind
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.boot.context.properties.bind.BindException
import org.springframework.boot.context.properties.bind.Binder
import org.springframework.boot.context.properties.source.ConfigurationPropertySources
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource
import org.springframework.core.env.SystemEnvironmentPropertySource
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * `mollu.student-art.*` binds in every context, whatever the kind says (plan step 4b, section 7,
 * test 5). That the command refuses an unusable kind is `BaseDataCliTest`'s.
 */
class StudentArtPropertiesTest {
    private fun bind(values: Map<String, String>): StudentArtProperties =
        Binder(MapConfigurationPropertySource(values))
            .bindOrCreate("mollu.student-art", StudentArtProperties::class.java)

    @Test
    fun `nothing set binds, with the icon copy's defaults and no kind`() {
        val defaults = bind(emptyMap())

        assertNull(defaults.kind)
        assertNull(defaults.artKind())
        assertEquals(StudentArtProperties(), defaults)
        assertEquals(
            StudentIconsProperties().copySettings(),
            defaults.copySettings().copy(name = "mollu.student-icons"),
        )
    }

    @Test
    fun `only collection and portrait are kinds of this command, and anything else still binds`() {
        assertEquals(StudentArtKind.COLLECTION, bind(mapOf("mollu.student-art.kind" to "collection")).artKind())
        assertEquals(StudentArtKind.PORTRAIT, bind(mapOf("mollu.student-art.kind" to " portrait ")).artKind())
        for (kind in listOf("", "icon", "memorial", "COLLECTION")) {
            assertNull(bind(mapOf("mollu.student-art.kind" to kind)).artKind(), "\"$kind\"")
        }
    }

    @Test
    fun `wrong limits are refused under their own names`() {
        val wrong =
            listOf(
                "mollu.student-art.max-consecutive-failures" to "0",
                "mollu.student-art.http.delay" to "-1ms",
                "mollu.student-art.http.max-bytes" to "0B",
            )
        for ((name, value) in wrong) {
            val error = assertThrows<BindException>(name) { bind(mapOf(name to value)) }
            val messages = generateSequence(error as Throwable) { it.cause }.mapNotNull { it.message }.joinToString()
            assertTrue("$name must" in messages, messages)
        }
    }

    @Test
    fun `environment variables in Spring's documented form bind`() {
        // Only a source named systemEnvironment gets the environment variable name mapping.
        val environment =
            SystemEnvironmentPropertySource(
                "systemEnvironment",
                mapOf<String, Any>(
                    "MOLLU_STUDENTART_KIND" to "portrait",
                    "MOLLU_STUDENTART_SOURCE" to "file:/opt/mollu/import/2026-11-29/",
                    "MOLLU_STUDENTART_ALL" to "true",
                ),
            )
        val bound =
            Binder(ConfigurationPropertySources.from(environment).filterNotNull())
                .bindOrCreate("mollu.student-art", StudentArtProperties::class.java)

        assertEquals(StudentArtKind.PORTRAIT, bound.artKind())
        assertEquals("file:/opt/mollu/import/2026-11-29/", bound.source)
        assertTrue(bound.all)
    }
}
