package mollu.archive.picture

import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.Visibility
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.multipart
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.json.JsonMapper
import java.awt.Color
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.isDirectory
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.name
import kotlin.io.path.readBytes
import kotlin.io.path.readText
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * `POST /api/v1/tactics/{publicId}/pictures` through MockMvc, the security filters and the
 * database (card pictures plan 4 and 10): the answer, the pending row, the local store and the
 * spool hand-over, who may upload, the refusals, and multipart on other endpoints. The asset store
 * and the spool are temporary folders of this class.
 */
class CardPictureApiTest : TacticDbTest() {
    private val json = JsonMapper.builder().build()

    private var author = 0L
    private var other = 0L
    private lateinit var publicId: String

    @BeforeEach
    fun setUp() {
        author = insertMember("picture-api-author")
        other = insertMember("picture-api-other")
        publicId = createTactic()
        emptySpool()
    }

    @Test
    fun `the author uploads a picture - answer, pending row, store and spool job`() {
        val png = TestPictures.png(TestPictures.marked(2400, 1200))
        val response =
            upload(png)
                .andExpect {
                    status { isCreated() }
                    content { contentTypeCompatibleWith(MediaType.APPLICATION_JSON) }
                }.andReturn()
                .response
        val answer = json.readTree(response.getContentAsString(Charsets.UTF_8))
        val id = answer["id"].asString()
        assertTrue(Regex("^p_[0-9a-f]{16}$").matches(id), id)
        assertEquals(1600, answer["width"].asInt())
        assertEquals(800, answer["height"].asInt())
        // A local store has the files at once.
        assertTrue(answer["stored"].asBoolean())
        val url = answer["url"].asString()
        val thumbUrl = answer["thumbUrl"].asString()
        assertTrue(Regex("^/images/user/card-pictures/[0-9a-f]{32}\\.webp$").matches(url), url)
        assertEquals(url.replace("/card-pictures/", "/card-pictures/thumb/"), thumbUrl)
        assertEquals(setOf("id", "url", "thumbUrl", "width", "height", "stored"), answer.propertyNames().toSet())

        val row = dsl.selectFrom(CARD_PICTURES).where(CARD_PICTURES.ID.eq(id)).fetchSingle()
        assertEquals("pending", row.state)
        assertEquals(dsl.fetchValue(TACTICS.ID, TACTICS.PUBLIC_ID.eq(publicId)), row.tacticId)
        assertEquals(author, row.ownerId)
        assertEquals(url.removePrefix("/images/"), row.storageKey)
        assertEquals(thumbUrl.removePrefix("/images/"), row.thumbKey)
        assertEquals(1600 to 800, row.width to row.height)
        assertNull(row.sourcePictureId)
        assertNull(row.removedReason)
        assertNotNull(row.storedAt)

        val large = objects.resolve(row.storageKey!!).readBytes()
        val thumb = objects.resolve(row.thumbKey!!).readBytes()
        assertEquals(large.size, row.bytes)
        assertEquals(PictureFormat.WEBP, CardPictureCodec.sniff(large))
        assertEquals(sha256(large), row.contentSha256)

        // The spool: both files as stored, and the job last, with only the ID and the action.
        assertEquals(
            setOf("$id.large", "$id.thumb", "$id.upload.job"),
            spool
                .listDirectoryEntries()
                .filter { !it.isDirectory() }
                .map { it.name }
                .toSet(),
        )
        assertContentEquals(large, spool.resolve("$id.large").readBytes())
        assertContentEquals(thumb, spool.resolve("$id.thumb").readBytes())
        assertEquals("""{"action":"upload","pictureId":"$id"}""" + "\n", spool.resolve("$id.upload.job").readText())
        // Nothing half-written is left.
        assertEquals(emptyList(), spool.resolve(CardPictureSpool.TMP).listDirectoryEntries())
    }

    @Test
    fun `an upload whose row cannot be written leaves no spool files`() {
        // A row insert that fails, as when the tactic is deleted during the decode.
        dsl.execute(
            "create function test_refuse_picture() returns trigger language plpgsql " +
                "as \$\$ begin raise exception 'refused'; end \$\$",
        )
        dsl.execute(
            "create trigger test_refuse_picture before insert on card_pictures " +
                "for each row execute function test_refuse_picture()",
        )
        try {
            runCatching { upload(TestPictures.png(TestPictures.solid(20, 20, Color.GREEN))) }
        } finally {
            dsl.execute("drop trigger test_refuse_picture on card_pictures")
            dsl.execute("drop function test_refuse_picture()")
        }

        assertEquals(0, dsl.fetchCount(CARD_PICTURES))
        assertEquals(emptyList(), spool.listDirectoryEntries().filter { !it.isDirectory() })
    }

    @Test
    fun `a PNG sent as photo jpg with image jpeg is read as the PNG it is`() {
        upload(TestPictures.png(TestPictures.solid(300, 200, Color.GREEN)), name = "photo.jpg", type = "image/jpeg")
            .andExpect {
                status { isCreated() }
                jsonPath("$.width") { value(300) }
            }
    }

    @Test
    fun `a visitor gets 401, another member 403 or 404, and a write without the token 403`() {
        val png = TestPictures.png(TestPictures.solid(20, 20, Color.GREEN))
        upload(png, who = null).andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        // A private tactic does not show itself to another member.
        upload(png, who = member(other)).andExpect { problem(404, "tacticNotFound") }
        setVisibility(publicId, Visibility.LINK)
        upload(png, who = member(other)).andExpect { problem(403, "notAuthor") }
        upload(png, csrf = false).andExpect { problem(403, SecurityProblems.CSRF) }
        upload(png, tactic = "AAAAAAAAAAAAAAAAAAAAAA").andExpect { problem(404, "tacticNotFound") }
        assertNothingWritten()
    }

    @Test
    fun `refused pictures answer their code and write nothing`() {
        upload("not a picture".toByteArray(), name = "a.png").andExpect { problem(400, "pictureFormat") }
        upload("""<svg xmlns="http://www.w3.org/2000/svg"/>""".toByteArray(), name = "a.svg", type = "image/svg+xml")
            .andExpect { problem(400, "pictureFormat") }
        upload(TestPictures.pngBomb(30_000, 30_000)).andExpect { problem(400, "picturePixels") }
        val tooLarge = ByteArray(CardPictureCodec.MAX_BYTES + 1)
        TestPictures.PNG_SIGNATURE.copyInto(tooLarge)
        upload(tooLarge).andExpect { problem(413, "pictureTooLarge") }
        assertNothingWritten()
    }

    @Test
    fun `a request without the part file is pictureFormat`() {
        mockMvc
            .multipart("/api/v1/tactics/$publicId/pictures") {
                file("picture", TestPictures.png(TestPictures.solid(20, 20, Color.GREEN)))
                with(member(author))
                with(mockMvc.withCsrf())
            }.andExpect { problem(400, "pictureFormat") }
    }

    @Test
    fun `a JSON body on the upload is 415`() {
        mockMvc
            .post("/api/v1/tactics/$publicId/pictures") {
                with(member(author))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = "{}"
            }.andExpect { status { isUnsupportedMediaType() } }
    }

    @Test
    fun `multipart on any other endpoint is 415`() {
        val png = TestPictures.png(TestPictures.solid(20, 20, Color.GREEN))
        for ((method, path) in listOf(
            HttpMethod.POST to "/api/v1/tactics",
            HttpMethod.PUT to "/api/v1/tactics/$publicId",
            HttpMethod.PUT to "/api/v1/tactics/$publicId/draft",
            HttpMethod.POST to "/api/v1/tactics/$publicId/fork",
            HttpMethod.PATCH to "/api/v1/me",
            HttpMethod.POST to "/api/v1/signup",
            HttpMethod.PUT to "/api/v1/tactics/$publicId/pictures",
            HttpMethod.POST to "/api/v1/tactics/$publicId/pictures/x",
        )) {
            mockMvc
                .multipart(method, path) {
                    file("file", png)
                    with(member(author))
                    with(mockMvc.withCsrf())
                }.andExpect { problem(415, MultipartOnlyForPicturesFilter.UNSUPPORTED_MEDIA_TYPE) }
        }
        assertEquals(1, dsl.fetchCount(TACTICS))
        assertNothingWritten()
    }

    private fun upload(
        bytes: ByteArray,
        who: RequestPostProcessor? = member(author),
        csrf: Boolean = true,
        tactic: String = publicId,
        name: String = "picture.png",
        type: String = "image/png",
    ): ResultActionsDsl =
        mockMvc.multipart("/api/v1/tactics/$tactic/pictures") {
            file(
                org.springframework.mock.web
                    .MockMultipartFile("file", name, type, bytes),
            )
            if (who != null) with(who)
            if (csrf) with(mockMvc.withCsrf())
        }

    private fun createTactic(): String {
        val response =
            mockMvc
                .post("/api/v1/tactics") {
                    with(member(author))
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content =
                        """{"bossKey":"alpha","content":"total_assault","terrain":"outdoor","armorType":"heavy",""" +
                        """"difficulty":"insane"}"""
                }.andExpect { status { isCreated() } }
                .andReturn()
                .response
        return json.readTree(response.getContentAsString(Charsets.UTF_8))["publicId"].asString()
    }

    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    private fun assertNothingWritten() {
        assertEquals(0, dsl.fetchCount(CARD_PICTURES))
        assertEquals(emptyList(), spool.listDirectoryEntries().filter { !it.isDirectory() })
        val pictures = objects.resolve("user/card-pictures")
        if (Files.exists(pictures)) {
            Files.walk(pictures).use { paths ->
                assertEquals(emptyList(), paths.filter { Files.isRegularFile(it) }.toList())
            }
        }
    }

    private fun emptySpool() {
        // Each test starts from an empty spool and store; the folders are this class's own.
        for (folder in listOf(spool, objects.resolve("user/card-pictures"))) {
            if (!Files.exists(folder)) continue
            Files.walk(folder).use { paths ->
                paths.sorted(Comparator.reverseOrder()).filter { it != folder }.forEach(Files::delete)
            }
        }
    }

    private fun sha256(bytes: ByteArray): String =
        java.util.HexFormat
            .of()
            .formatHex(
                java.security.MessageDigest
                    .getInstance("SHA-256")
                    .digest(bytes),
            )

    companion object {
        private val store: Path = Files.createTempDirectory("mollu-picture-store-")
        private val spool: Path = Files.createTempDirectory("mollu-picture-spool-")
        private val objects: Path = store.resolve("objects")

        @JvmStatic
        @DynamicPropertySource
        fun folders(registry: DynamicPropertyRegistry) {
            registry.add("mollu.assets.store") { store.toUri().toString() }
            registry.add("mollu.card-pictures.spool") { spool.toString() }
        }
    }
}
