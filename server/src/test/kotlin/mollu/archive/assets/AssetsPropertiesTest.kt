package mollu.archive.assets

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.boot.context.properties.bind.BindException
import org.springframework.boot.context.properties.bind.Binder
import org.springframework.boot.context.properties.source.ConfigurationPropertySources
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource
import org.springframework.core.env.SystemEnvironmentPropertySource
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * `mollu.assets.*` binds, normalizes and refuses wrong shapes when bound (plan step 4, section 14,
 * test 3). No database, no context: the same [Binder] Spring uses.
 */
class AssetsPropertiesTest {
    private fun bind(values: Map<String, String>): AssetsProperties =
        Binder(MapConfigurationPropertySource(values)).bindOrCreate("mollu.assets", AssetsProperties::class.java)

    private fun refused(
        values: Map<String, String>,
        expected: String,
    ) {
        val error = assertThrows<BindException>(values.toString()) { bind(values) }
        val messages = generateSequence(error as Throwable) { it.cause }.mapNotNull { it.message }.joinToString(" | ")
        assertTrue(expected in messages, messages)
    }

    @Test
    fun `the defaults pass`() {
        val defaults = bind(emptyMap())

        assertEquals("file:storage/assets/", defaults.store)
        assertEquals("file:storage/assets/", defaults.storeRoot)
        assertTrue(defaults.isLocal)
        assertFalse(defaults.isS3)
        assertEquals("/images/", defaults.baseUrl)
        assertEquals("ap-northeast-2", defaults.s3.region)
        assertNull(defaults.s3.endpoint)
        assertEquals(Duration.ofSeconds(10), defaults.s3.connectTimeout)
        assertEquals(Duration.ofSeconds(30), defaults.s3.socketTimeout)
        assertEquals(AssetsProperties(), defaults)
    }

    @Test
    fun `the store gets a trailing slash`() {
        assertEquals("file:/x/", bind(mapOf("mollu.assets.store" to "file:/x")).storeRoot)
        assertEquals("file:/x/", bind(mapOf("mollu.assets.store" to "file:/x/")).storeRoot)
        assertEquals("file:C:/tmp/assets/", bind(mapOf("mollu.assets.store" to " file:C:/tmp/assets ")).storeRoot)

        val s3 = mapOf("mollu.assets.base-url" to "https://assets.example.test/")
        val bucket = bind(s3 + ("mollu.assets.store" to "s3://test-bucket"))
        assertEquals("s3://test-bucket/", bucket.storeRoot)
        assertTrue(bucket.isS3)
        assertEquals("test-bucket", bucket.s3Bucket)
        assertEquals("s3://test-bucket/", bind(s3 + ("mollu.assets.store" to "s3://test-bucket/")).storeRoot)
        assertEquals(
            "s3://mollu-archive-assets-123456789012/",
            bind(s3 + ("mollu.assets.store" to "s3://mollu-archive-assets-123456789012/")).storeRoot,
        )
    }

    @Test
    fun `a store that is no folder and no bucket is refused`() {
        val s3 = mapOf("mollu.assets.base-url" to "https://assets.example.test/")
        refused(mapOf("mollu.assets.store" to "ftp://example.test/x/"), "file:<folder> or s3://<bucket>/")
        refused(mapOf("mollu.assets.store" to "storage/assets/"), "file:<folder> or s3://<bucket>/")
        refused(mapOf("mollu.assets.store" to "classpath:static/"), "file:<folder> or s3://<bucket>/")
        refused(mapOf("mollu.assets.store" to "file:"), "needs a folder")
        refused(s3 + ("mollu.assets.store" to "s3://B/"), "s3://<bucket>/")
        refused(s3 + ("mollu.assets.store" to "s3://Test-Bucket/"), "s3://<bucket>/")
        refused(s3 + ("mollu.assets.store" to "s3://test-bucket/path/"), "no path")
        refused(s3 + ("mollu.assets.store" to "s3://ab/"), "3 to 63")
        refused(s3 + ("mollu.assets.store" to "s3://"), "s3://<bucket>/")
    }

    @Test
    fun `a file store serves under images and nowhere else`() {
        assertEquals(
            "/images/",
            bind(mapOf("mollu.assets.store" to "file:/x/", "mollu.assets.base-url" to "/images/")).baseUrl,
        )
        for (url in listOf("/img/", "/images", "https://assets.example.test/", "images/")) {
            refused(mapOf("mollu.assets.store" to "file:/x/", "mollu.assets.base-url" to url), "mollu.assets.base-url")
        }
    }

    @Test
    fun `an s3 store needs an absolute https base URL`() {
        val store = mapOf("mollu.assets.store" to "s3://test-bucket/")
        assertEquals(
            "https://assets.mollu-archive.app/",
            bind(store + ("mollu.assets.base-url" to "https://assets.mollu-archive.app/")).baseUrl,
        )
        assertEquals(
            "https://d111111abcdef8.cloudfront.net/",
            bind(store + ("mollu.assets.base-url" to "https://d111111abcdef8.cloudfront.net/")).baseUrl,
        )
        for (url in listOf(
            "/images/",
            "http://assets.example.test/",
            "https://assets.example.test",
            "https://assets.example.test/?v=1/",
            "https://assets.example.test/#x/",
            "https:///",
            "//assets.example.test/",
        )) {
            refused(store + ("mollu.assets.base-url" to url), "mollu.assets.base-url")
        }
        // The default base URL belongs to a file store.
        refused(store, "mollu.assets.base-url")
    }

    @Test
    fun `an endpoint belongs to an s3 store and is an http address`() {
        val s3 =
            mapOf(
                "mollu.assets.store" to "s3://test-bucket/",
                "mollu.assets.base-url" to "https://assets.example.test/",
            )
        assertEquals(
            "http://127.0.0.1:9000",
            bind(s3 + ("mollu.assets.s3.endpoint" to "http://127.0.0.1:9000")).s3.endpoint,
        )

        refused(mapOf("mollu.assets.s3.endpoint" to "http://127.0.0.1:9000"), "only for an s3:// store")
        refused(
            mapOf("mollu.assets.store" to "file:/x/", "mollu.assets.s3.endpoint" to "http://127.0.0.1:9000"),
            "only for an s3:// store",
        )
        refused(s3 + ("mollu.assets.s3.endpoint" to "ftp://127.0.0.1:9000"), "http:// or https://")
        refused(s3 + ("mollu.assets.s3.endpoint" to "127.0.0.1:9000"), "http:// or https://")
    }

    @Test
    fun `the s3 timeouts bind from text`() {
        val set =
            bind(
                mapOf(
                    "mollu.assets.store" to "s3://test-bucket/",
                    "mollu.assets.base-url" to "https://assets.example.test/",
                    "mollu.assets.s3.region" to "us-east-1",
                    "mollu.assets.s3.connect-timeout" to "300ms",
                    "mollu.assets.s3.socket-timeout" to "10s",
                ),
            )
        assertEquals("us-east-1", set.s3.region)
        assertEquals(Duration.ofMillis(300), set.s3.connectTimeout)
        assertEquals(Duration.ofSeconds(10), set.s3.socketTimeout)
    }

    @Test
    fun `environment variables in Spring's documented form bind`() {
        // Only a source named systemEnvironment gets the environment variable name mapping.
        val environment =
            SystemEnvironmentPropertySource(
                "systemEnvironment",
                mapOf<String, Any>(
                    "MOLLU_ASSETS_STORE" to "s3://test-bucket/",
                    "MOLLU_ASSETS_BASEURL" to "https://assets.example.test/",
                    "MOLLU_ASSETS_S3_CONNECTTIMEOUT" to "5s",
                ),
            )
        val bound =
            Binder(ConfigurationPropertySources.from(environment).filterNotNull())
                .bindOrCreate("mollu.assets", AssetsProperties::class.java)

        assertEquals("s3://test-bucket/", bound.storeRoot)
        assertEquals("https://assets.example.test/", bound.baseUrl)
        assertEquals(Duration.ofSeconds(5), bound.s3.connectTimeout)
    }
}
