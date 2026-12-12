package mollu.archive.picture

import jakarta.servlet.ServletContext
import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.security.FAKE_SUBJECT_PREFIX
import mollu.archive.security.GoogleLoginTest
import mollu.archive.security.TestBrowser
import mollu.archive.tactic.TacticTestData
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.awt.Color
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The upload through the real server (Tomcat), where the multipart limits and the temporary part
 * files are real (card pictures plan 4 "Request body limit"): the parts are written to the
 * container's temporary folder and nothing of them is left after the request, also when the request
 * is over the 8 MiB limit.
 */
class CardPictureUploadServerTest : GoogleLoginTest() {
    @Autowired
    lateinit var servletContext: ServletContext

    @BeforeEach
    fun baseData() {
        dsl.execute(
            "truncate tactics, tactic_parties, tactic_party_members, gimmicks, season_armor_types, seasons, " +
                "boss_terrains, bosses, students, operation_flags restart identity cascade",
        )
        TacticTestData.insert(dsl)
    }

    @Test
    fun `an upload and an upload over 8 MiB leave no temporary file`() {
        val temp = servletContext.getAttribute(ServletContext.TEMPDIR) as File
        val before = filesUnder(temp)
        val browser = signedUpBrowser()
        val publicId = createTactic(browser)

        val png = TestPictures.png(TestPictures.marked(1200, 900))
        val ok = browser.sendBytes("POST", "/api/v1/tactics/$publicId/pictures", multipart(png), CONTENT_TYPE)
        assertEquals(201, ok.status, ok.toString())
        assertEquals(1, dsl.fetchCount(CARD_PICTURES))
        assertNoNewFiles(temp, before)

        val tooLarge = ByteArray(CardPictureCodec.MAX_BYTES + 1)
        TestPictures.PNG_SIGNATURE.copyInto(tooLarge)
        val refused = browser.sendBytes("POST", "/api/v1/tactics/$publicId/pictures", multipart(tooLarge), CONTENT_TYPE)
        assertEquals(413, refused.status, refused.toString())
        assertTrue(
            refused.headers
                .firstValue("Content-Type")
                .orElse("")
                .startsWith("application/problem+json"),
        )
        assertEquals("pictureTooLarge", refused.json["code"].asString())
        assertEquals(1, dsl.fetchCount(CARD_PICTURES))
        assertNoNewFiles(temp, before)
    }

    @Test
    fun `multipart to another endpoint is 415 through the real server too`() {
        val browser = signedUpBrowser()
        val png = TestPictures.png(TestPictures.solid(20, 20, Color.GREEN))
        val reply = browser.sendBytes("POST", "/api/v1/tactics", multipart(png), CONTENT_TYPE)
        assertEquals(415, reply.status, reply.toString())
        assertEquals(MultipartOnlyForPicturesFilter.UNSUPPORTED_MEDIA_TYPE, reply.json["code"].asString())
    }

    private fun signedUpBrowser(): TestBrowser {
        setSignupOpen(true)
        val browser = browser()
        browser.logInWithGoogle("${FAKE_SUBJECT_PREFIX}picture-upload")
        signUp(browser).let { assertEquals(200, it.status, it.toString()) }
        return browser
    }

    private fun createTactic(browser: TestBrowser): String {
        val reply =
            browser.send(
                "POST",
                "/api/v1/tactics",
                """{"bossKey":"alpha","content":"total_assault","terrain":"outdoor","armorType":"heavy",""" +
                    """"difficulty":"insane"}""",
            )
        assertEquals(201, reply.status, reply.toString())
        return reply.json["publicId"].asString()
    }

    /** Tomcat deletes the part files when it recycles the request, just after the answer is sent. */
    private fun assertNoNewFiles(
        folder: File,
        before: Set<Path>,
    ) {
        val until = System.nanoTime() + 3_000_000_000L
        var left = filesUnder(folder) - before
        while (left.isNotEmpty() && System.nanoTime() < until) {
            Thread.sleep(50)
            left = filesUnder(folder) - before
        }
        assertEquals(emptySet(), left)
    }

    private fun filesUnder(folder: File): Set<Path> {
        if (!folder.exists()) return emptySet()
        return Files.walk(folder.toPath()).use { paths -> paths.filter { Files.isRegularFile(it) }.toList().toSet() }
    }

    private fun multipart(bytes: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        out.writeBytes(
            (
                "--$BOUNDARY\r\n" +
                    "Content-Disposition: form-data; name=\"file\"; filename=\"picture.png\"\r\n" +
                    "Content-Type: image/png\r\n\r\n"
            ).toByteArray(Charsets.US_ASCII),
        )
        out.writeBytes(bytes)
        out.writeBytes("\r\n--$BOUNDARY--\r\n".toByteArray(Charsets.US_ASCII))
        return out.toByteArray()
    }

    companion object {
        private const val BOUNDARY = "card-picture-test-boundary"
        private const val CONTENT_TYPE = "multipart/form-data; boundary=$BOUNDARY"

        private val store: Path = Files.createTempDirectory("mollu-picture-store-")
        private val spool: Path = Files.createTempDirectory("mollu-picture-spool-")

        @JvmStatic
        @DynamicPropertySource
        fun folders(registry: DynamicPropertyRegistry) {
            registry.add("mollu.assets.store") { store.toUri().toString() }
            registry.add("mollu.card-pictures.spool") { spool.toString() }
        }
    }
}
