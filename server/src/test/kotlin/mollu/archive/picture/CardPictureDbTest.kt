package mollu.archive.picture

import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticApiTest
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.document.TacticDocument
import org.junit.jupiter.api.BeforeEach
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.nio.file.Files
import java.nio.file.Path
import java.security.SecureRandom
import java.time.Duration
import java.time.ZoneOffset
import java.util.HexFormat
import kotlin.io.path.isDirectory
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.name
import kotlin.test.fail

/**
 * Base of the card picture tests that need tactics, a local asset store and a spool (Step 14b,
 * card pictures plan 10). The store and the spool are temporary folders shared by the subclasses,
 * so they share one context; each test starts with both empty.
 */
abstract class CardPictureDbTest : TacticDbTest() {
    val json: JsonMapper = JsonMapper.builder().build()
    private val random = SecureRandom()

    @Autowired
    lateinit var pictureService: CardPictureService

    @BeforeEach
    fun emptyFolders() {
        pictureService.attempts.clear()
        for (folder in listOf(spool, objects.resolve("user/card-pictures"))) {
            if (!Files.exists(folder)) continue
            Files.walk(folder).use { paths ->
                paths.sorted(Comparator.reverseOrder()).filter { it != folder }.forEach(Files::delete)
            }
        }
    }

    fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    fun body(response: MockHttpServletResponse): JsonNode = json.readTree(response.getContentAsString(Charsets.UTF_8))

    fun createTactic(author: Long): String =
        body(
            mockMvc
                .post("/api/v1/tactics") {
                    with(member(author))
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = TacticApiTest.CREATE_BODY
                }.andExpect { status { isCreated() } }
                .andReturn()
                .response,
        )["publicId"].asString()

    fun tacticId(publicId: String): Long = dsl.fetchValue(TACTICS.ID, TACTICS.PUBLIC_ID.eq(publicId))!!

    fun revision(publicId: String): Long = dsl.fetchValue(TACTICS.REVISION, TACTICS.PUBLIC_ID.eq(publicId))!!

    /** `PUT /tactics/{publicId}` of [document] at the current revision, by [who]. */
    fun save(
        publicId: String,
        document: TacticDocument,
        who: Long,
    ): ResultActionsDsl =
        mockMvc.put("/api/v1/tactics/$publicId") {
            with(member(who))
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = TacticApiTest.saveBody(revision(publicId), TacticApiTest.documentJson(document))
        }

    /**
     * A `card_pictures` row as an upload (or, with [sourceId], a fork) leaves it, with both files in
     * the local store unless not [files]. [createdAgo] moves its creation time back (and its removal
     * time, for a removed row). Not [stored]: the worker has not put its files in the store yet.
     */
    fun insertPicture(
        tacticId: Long?,
        ownerId: Long?,
        state: String = "pending",
        removedReason: String? = null,
        sourceId: String? = null,
        bytes: Int = 1000,
        sha256: String = "a".repeat(64),
        createdAgo: Duration = Duration.ofMinutes(5),
        files: Boolean = true,
        stored: Boolean = true,
    ): String {
        val id = "p_" + hex(8)
        val name = hex(16) + ".webp"
        val now = clock.now()
        val created = now.minus(createdAgo).atOffset(ZoneOffset.UTC)
        dsl
            .insertInto(CARD_PICTURES)
            .set(CARD_PICTURES.ID, id)
            .set(CARD_PICTURES.TACTIC_ID, tacticId)
            .set(CARD_PICTURES.OWNER_ID, ownerId)
            .set(CARD_PICTURES.STORAGE_KEY, LARGE + name)
            .set(CARD_PICTURES.THUMB_KEY, THUMB + name)
            .set(CARD_PICTURES.CONTENT_SHA256, sha256)
            .set(CARD_PICTURES.SOURCE_PICTURE_ID, sourceId)
            .set(CARD_PICTURES.WIDTH, 40)
            .set(CARD_PICTURES.HEIGHT, 30)
            .set(CARD_PICTURES.BYTES, bytes)
            .set(CARD_PICTURES.STATE, state)
            .set(CARD_PICTURES.REMOVED_REASON, removedReason ?: if (state == "removed") "orphan" else null)
            .set(CARD_PICTURES.STORED_AT, if (stored) created else null)
            .set(CARD_PICTURES.CREATED_AT, created)
            .set(CARD_PICTURES.ATTACHED_AT, if (state == "attached") created else null)
            .set(CARD_PICTURES.REMOVED_AT, if (state == "removed") created else null)
            .execute()
        if (files) writeObjects(LARGE + name, THUMB + name)
        return id
    }

    fun writeObjects(vararg keys: String) {
        for (key in keys) {
            val file = objects.resolve(key)
            Files.createDirectories(file.parent)
            Files.write(file, "$key bytes".toByteArray())
        }
    }

    fun row(id: String) = dsl.selectFrom(CARD_PICTURES).where(CARD_PICTURES.ID.eq(id)).fetchSingle()

    /** The names of the spool's job files. */
    fun jobs(): Set<String> =
        if (!Files.exists(spool)) {
            emptySet()
        } else {
            spool
                .listDirectoryEntries()
                .filter { !it.isDirectory() && it.name.endsWith(CardPictureSpool.JOB) }
                .map { it.name }
                .toSet()
        }

    /**
     * Waits until another connection waits for a lock this test's transaction holds, or fails with
     * [what]. pg_locks is read live, not from a snapshot of this transaction.
     */
    fun awaitLockWait(what: String) {
        val deadline = System.nanoTime() + Duration.ofSeconds(15).toNanos()
        while (System.nanoTime() < deadline) {
            val waiting = dsl.fetchValue("select count(*) from pg_locks where not granted") as Number
            if (waiting.toInt() > 0) return
            Thread.sleep(50)
        }
        fail(what)
    }

    fun stored(key: String): Boolean = Files.exists(objects.resolve(key))

    private fun hex(bytes: Int): String = HexFormat.of().formatHex(ByteArray(bytes).also(random::nextBytes))

    companion object {
        const val LARGE = "user/card-pictures/"
        const val THUMB = "user/card-pictures/thumb/"

        val store: Path = Files.createTempDirectory("mollu-picture-rows-store-")
        val spool: Path = Files.createTempDirectory("mollu-picture-rows-spool-")
        val objects: Path = store.resolve("objects")

        @JvmStatic
        @DynamicPropertySource
        fun folders(registry: DynamicPropertyRegistry) {
            registry.add("mollu.assets.store") { store.toUri().toString() }
            registry.add("mollu.card-pictures.spool") { spool.toString() }
        }
    }
}
