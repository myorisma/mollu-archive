package mollu.archive.web

import mollu.archive.assets.AssetStore
import mollu.archive.assets.S3AssetStore
import mollu.archive.assets.TestWebp
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.basedata.BaseDataJson
import mollu.archive.basedata.Origin
import mollu.archive.basedata.images.StudentArtCopier
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.picture.CdnInvalidator
import org.hamcrest.Matchers.containsString
import org.hamcrest.Matchers.not
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.ApplicationContext
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.http.HttpHeaders
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.context.TestPropertySource
import org.springframework.test.util.AopTestUtils
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.lang.reflect.Field
import java.lang.reflect.Modifier
import java.nio.file.Files
import java.nio.file.Path
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.io.path.createDirectories
import kotlin.io.path.writeBytes
import kotlin.io.path.writeText
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Test 7 of plan step 4, section 14 (I5): with a `file:` store the app serves the store's
 * `objects/` folder under `/images/`, with the year-long immutable cache header and the no-index
 * header. A missing file, a path without an ending and the store's own files beside `objects/`
 * (`STOP`, `.tmp/`) are 404 and never the screen. The two subclasses give the store setting with
 * and without the trailing `/`; both must mean the same folder.
 */
@SpringBootTest
@AutoConfigureMockMvc
abstract class AssetServingTest {
    @Autowired
    lateinit var mockMvc: MockMvc

    /** The store's root folder, the same for the whole context. */
    abstract val root: Path

    @BeforeEach
    fun storeFiles() {
        root.resolve("objects/students/icon").createDirectories()
        root.resolve("objects/$KEY").writeBytes(TestWebp.bytes(91001))
        // The local store's own files, which must have no address.
        root.resolve("STOP").writeText("")
        root.resolve(".tmp").createDirectories()
        root.resolve(".tmp/x").writeText("")
    }

    @Test
    fun `an asset is served as webp, kept for good and kept out of search engines`() {
        mockMvc.get("/images/$KEY").andExpect {
            status { isOk() }
            content { contentType("image/webp") }
            content { bytes(TestWebp.bytes(91001)) }
            header { string(HttpHeaders.CACHE_CONTROL, "max-age=31536000, public, immutable") }
            header { string("X-Robots-Tag", "noindex, nofollow") }
        }
    }

    /** Review of PR 393: the dev store serves the brand SVG on the app origin, so it gets the CDN's CSP. */
    @Test
    fun `an asset carries the CDN's CSP that runs nothing, an SVG too`() {
        root.resolve("objects/brand").createDirectories()
        root.resolve("objects/$SVG_KEY").writeText(
            """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0"/></svg>""",
        )
        for (path in listOf("/images/$KEY", "/images/$SVG_KEY")) {
            mockMvc.get(path).andExpect {
                status { isOk() }
                header { string("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox") }
            }
        }
        mockMvc.get("/images/$SVG_KEY").andExpect { content { contentType("image/svg+xml") } }
    }

    @Test
    fun `a missing asset and the store's own files are 404, never the screen`() {
        for (path in listOf(
            "/images/students/icon/91002-0123456789ab.webp",
            "/images/foo",
            "/images/students/icon/",
            "/images",
            "/images/STOP",
            "/images/.tmp/x",
        )) {
            mockMvc.get(path).andExpect {
                status { isNotFound() }
                content { string(not(containsString("test index"))) }
            }
        }
    }

    companion object {
        const val KEY = "students/icon/91001-0123456789ab.webp"
        const val SVG_KEY = "brand/x-white-0123456789ab.svg"

        /** `file:C:/…/x` on Windows, `file:/…/x` elsewhere: no trailing `/`. */
        fun withoutSlash(folder: Path): String = "file:" + folder.toAbsolutePath().toString().replace('\\', '/')
    }
}

/** The store as `file:///…/` (with the trailing `/`), the form the browser test passes. */
class AssetServingWithSlashTest : AssetServingTest() {
    override val root: Path get() = folder

    companion object {
        private val folder: Path = Files.createTempDirectory("mollu-assets-")

        @JvmStatic
        @DynamicPropertySource
        fun store(registry: DynamicPropertyRegistry) {
            registry.add("mollu.assets.store") { folder.toUri().toString().also { check(it.endsWith("/")) } }
        }

        @JvmStatic
        @AfterAll
        fun removeFolder() {
            folder.toFile().deleteRecursively()
        }
    }
}

/** The store as `file:<folder>` without the trailing `/`: the app adds it (`storeRoot`). */
class AssetServingWithoutSlashTest : AssetServingTest() {
    override val root: Path get() = folder

    companion object {
        private val folder: Path = Files.createTempDirectory("mollu-assets-")

        @JvmStatic
        @DynamicPropertySource
        fun store(registry: DynamicPropertyRegistry) {
            registry.add("mollu.assets.store") { withoutSlash(folder) }
        }

        @JvmStatic
        @AfterAll
        fun removeFolder() {
            folder.toFile().deleteRecursively()
        }
    }
}

/**
 * The production settings (an `s3://` store and the CDN address) in a web context: it starts
 * without AWS credentials, since the web app never opens the store (only the copy command does).
 * `imageUrl` is the CDN address plus the key, and the app serves nothing under `/images/`.
 * The context holds no asset store and no bean of an AWS SDK type, and no app bean keeps one in a
 * field (I8): the S3 client exists only in a copy command, made when it runs.
 */
@AutoConfigureMockMvc
@TestPropertySource(
    properties = [
        "mollu.assets.store=s3://test-bucket/",
        "mollu.assets.base-url=https://assets.example.test/",
    ],
)
class AssetServingS3SettingsTest : BaseDataDbTest() {
    @Autowired
    lateinit var mockMvc: MockMvc

    @Autowired
    lateinit var context: ApplicationContext

    @Test
    fun `the web context holds no asset store and nothing of the AWS SDK`() {
        assertEquals(emptyList(), context.getBeanNamesForType(AssetStore::class.java).toList())
        assertEquals(emptyList(), context.getBeanNamesForType(S3AssetStore::class.java).toList())

        val types = context.beanDefinitionNames.associateWith { context.getType(it, false) }
        // The copy command's bean is wired here too; it opens its store only when it runs.
        assertTrue(types.values.any { it != null && StudentArtCopier::class.java.isAssignableFrom(it) })
        assertEquals(
            emptyMap(),
            types.filterValues { it != null && it.name.startsWith(AWS_SDK) },
        )
        assertEquals(
            emptyMap(),
            types.filterValues { it != null && CdnInvalidator::class.java.isAssignableFrom(it) },
        )
    }

    /**
     * A store or a client need not be a bean: a bean could open one when it is made and keep it in
     * a field. So this looks into the fields of every app bean the context has made (behind any
     * proxy), including an initialized `by lazy`, for an asset store or an AWS SDK object.
     */
    @Test
    fun `no bean of the app opens a store or an S3 client when the context starts`() {
        val factory = (context as ConfigurableApplicationContext).beanFactory
        val beans =
            factory.singletonNames
                .mapNotNull { name -> factory.getSingleton(name)?.let { name to behindProxies(it) } }
                .filter { (_, bean) -> bean.javaClass.name.startsWith("mollu.archive.") }
        // Not an empty check: the copy command's bean is among them.
        assertTrue(beans.any { (_, bean) -> bean is StudentArtCopier }, beans.map { it.first }.toString())

        val held =
            beans.flatMap { (name, bean) ->
                instanceFields(bean.javaClass)
                    .filter { it.trySetAccessible() }
                    .mapNotNull { field -> unwrapLazy(field.get(bean))?.let { "$name.${field.name}" to it } }
                    .filter { (_, value) ->
                        value is AssetStore || value is CdnInvalidator ||
                            value.javaClass.name.startsWith(AWS_SDK)
                    }.map { (where, value) -> "$where: ${value.javaClass.name}" }
            }
        assertEquals(emptyList(), held)
    }

    private fun behindProxies(bean: Any): Any = AopTestUtils.getUltimateTargetObject(bean)

    private fun instanceFields(type: Class<*>): List<Field> =
        generateSequence(type) { it.superclass }
            .takeWhile { it != Any::class.java }
            .flatMap { it.declaredFields.asSequence() }
            .filterNot { Modifier.isStatic(it.modifiers) }
            .toList()

    private fun unwrapLazy(value: Any?): Any? =
        when {
            value is Lazy<*> && value.isInitialized() -> value.value
            value is Lazy<*> -> null
            else -> value
        }

    @Test
    fun `imageUrl is the cdn address and the app serves no images`() {
        val now = OffsetDateTime.now(ZoneOffset.UTC)
        dsl
            .insertInto(STUDENTS)
            .set(STUDENTS.ID, 90001)
            .set(STUDENTS.ORIGIN, Origin.MANUAL)
            .set(STUDENTS.NAME, "수동학생")
            .set(STUDENTS.ROLE, "special")
            .set(STUDENTS.ATTACK_TYPE, "sonic")
            .set(STUDENTS.DEFENSE_TYPE, "elastic")
            .set(STUDENTS.RELEASED_JP, true)
            .set(STUDENTS.RELEASED_GLOBAL, false)
            .set(STUDENTS.IMAGE_KEY, "students/icon/90001-0123456789ab.webp")
            .set(STUDENTS.CREATED_AT, now)
            .set(STUDENTS.UPDATED_AT, now)
            .execute()

        val body =
            mockMvc
                .get("/api/v1/students")
                .andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8)
        assertEquals(
            "https://assets.example.test/students/icon/90001-0123456789ab.webp",
            BaseDataJson.mapper
                .readTree(body)
                .at("/students/0/imageUrl")
                .stringValue(),
        )

        for (path in listOf("/images/students/icon/90001-0123456789ab.webp", "/images/foo", "/images")) {
            mockMvc.get(path).andExpect {
                status { isNotFound() }
                content { string(not(containsString("test index"))) }
            }
        }
    }

    companion object {
        private const val AWS_SDK = "software.amazon.awssdk."
    }
}
