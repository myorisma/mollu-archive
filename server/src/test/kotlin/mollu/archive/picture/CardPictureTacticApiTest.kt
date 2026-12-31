package mollu.archive.picture

import mollu.archive.account.AccountSettings
import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticLimits
import mollu.archive.tactic.TacticSamples
import mollu.archive.tactic.Visibility
import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import org.hamcrest.Matchers.contains
import org.jooq.JSON
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.http.MediaType
import org.springframework.mock.web.MockMultipartFile
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.multipart
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import tools.jackson.databind.JsonNode
import java.awt.Color
import java.io.InputStream
import java.nio.file.Files
import java.nio.file.Path
import java.time.Duration
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Card pictures in tactic documents (Step 14b, card pictures plan 3.1, 3.4, 7, 9 and 10; spec 6.3,
 * 6.5, 6.6, 8): the document field, the save checks, the side maps of the read and edit answers,
 * the removals of a save, a tactic delete and a withdrawal, the quotas and the copies of a fork.
 */
@ExtendWith(OutputCaptureExtension::class)
class CardPictureTacticApiTest : CardPictureDbTest() {
    @Autowired
    lateinit var accounts: AccountSettings

    @Autowired
    lateinit var transactionManager: PlatformTransactionManager

    @Autowired
    lateinit var pictures: CardPictures

    private var author = 0L
    private var other = 0L
    private lateinit var publicId: String
    private var tacticId = 0L

    @BeforeEach
    fun setUp() {
        author = insertMember("picture-rows-author")
        other = insertMember("picture-rows-other")
        publicId = createTactic(author)
        tacticId = tacticId(publicId)
    }

    // ---- the document ----

    @Test
    fun `a card's picture reads and writes as an object with the ID only`() {
        val document = withPictures("p_0123456789abcdef")
        val text = TacticJson.mapper.writeValueAsString(document)
        assertTrue(""""picture":{"id":"p_0123456789abcdef"}""" in text, text)
        assertEquals(document, TacticJson.mapper.readValue(text, TacticDocument::class.java))
        // A card without one writes nothing for it.
        assertFalse("picture" in TacticJson.mapper.writeValueAsString(withPictures(null)))
        // The strict mapper: no other member in the object, no ID left out.
        for (bad in listOf("""{"id":"p_0123456789abcdef","url":"x"}""", "{}")) {
            assertFailsWith<Exception> {
                TacticJson.mapper.readValue(
                    text.replace("""{"id":"p_0123456789abcdef"}""", bad),
                    TacticDocument::class.java,
                )
            }
        }
    }

    // ---- the save checks (spec 6.5-14) ----

    @Test
    fun `a save attaches its pending pictures and the answers carry them in the side map`() {
        val first = insertPicture(tacticId, author)
        val second = insertPicture(tacticId, author)
        save(publicId, withPictures(first, null, second), author).andExpect { status { isOk() } }

        for (id in listOf(first, second)) {
            val row = row(id)
            assertEquals("attached", row.state)
            assertNotNull(row.attachedAt)
        }
        val read = read(publicId)
        assertEquals(setOf(first, second), read["pictures"].propertyNames().toSet())
        val picture = read["pictures"][first]
        val row = row(first)
        assertEquals("/images/${row.storageKey}", picture["url"].asString())
        assertEquals("/images/${row.thumbKey}", picture["thumbUrl"].asString())
        assertEquals(40, picture["width"].asInt())
        assertEquals(30, picture["height"].asInt())
        assertTrue(picture["stored"].asBoolean())
        assertEquals(setOf("url", "thumbUrl", "width", "height", "stored"), picture.propertyNames().toSet())
        assertEquals(read["pictures"], edit(publicId)["pictures"])
    }

    @Test
    fun `a picture the worker has not stored yet answers stored false`() {
        val id = insertPicture(tacticId, author)
        dsl
            .update(CARD_PICTURES)
            .setNull(CARD_PICTURES.STORED_AT)
            .where(CARD_PICTURES.ID.eq(id))
            .execute()
        save(publicId, withPictures(id), author).andExpect { status { isOk() } }
        assertFalse(read(publicId)["pictures"][id]["stored"].asBoolean())
    }

    @Test
    fun `unknown, foreign and malformed IDs and one ID on two cards are refused, naming the card`() {
        val otherTactic = tacticId(createTactic(other))
        val foreign = insertPicture(otherTactic, other)
        val mine = insertPicture(tacticId, author)
        val errors =
            refused(withPictures("p_0000000000000000", foreign, "not-an-id", mine, mine))
        val card = "/tactic/document/parties/0/steps"
        assertEquals(
            listOf(
                "unknownPicture" to "$card/0/picture/id",
                "unknownPicture" to "$card/1/picture/id",
                "unknownPicture" to "$card/2/picture/id",
                "duplicatePicture" to "$card/4/picture/id",
            ),
            errors,
        )
        // Nothing changed.
        assertEquals("pending", row(mine).state)
        assertEquals(0L, revision(publicId))
    }

    @Test
    fun `a removed picture is dropped from the stored document and the save passes`() {
        val removed = insertPicture(tacticId, author, state = "removed", removedReason = "admin")
        val kept = insertPicture(tacticId, author)
        save(publicId, withPictures(removed, kept), author).andExpect { status { isOk() } }

        val stored = storedDocument()
        assertEquals(listOf(null, kept), pictureIds(stored))
        assertEquals(setOf(kept), read(publicId)["pictures"].propertyNames().toSet())
        assertEquals("removed", row(removed).state)
    }

    @Test
    fun `a save answers the removed pictures it dropped, in document order, and none when none`() {
        val orphan = insertPicture(tacticId, author, state = "removed", removedReason = "orphan")
        val admin = insertPicture(tacticId, author, state = "removed", removedReason = "admin")
        val kept = insertPicture(tacticId, author)
        save(publicId, withPictures(orphan, kept, admin), author).andExpect {
            status { isOk() }
            jsonPath("$.droppedPictureIds") { value(contains(orphan, admin)) }
        }
        assertEquals(listOf(null, kept, null), pictureIds(storedDocument()))
        // A normal save answers an empty list.
        save(publicId, withPictures(null, kept), author).andExpect {
            status { isOk() }
            jsonPath("$.droppedPictureIds") { isArray() }
            jsonPath("$.droppedPictureIds.length()") { value(0) }
        }
    }

    @Test
    fun `a save answers a picture an earlier save deleted, brought back by undo, as dropped`() {
        val id = insertPicture(tacticId, author)
        save(publicId, withPictures(id), author).andExpect { status { isOk() } }
        save(publicId, withPictures(null), author).andExpect { status { isOk() } }
        assertEquals("deleted", row(id).removedReason)
        // Undo brings the card's picture back into the document the screen sends.
        save(publicId, withPictures(id), author).andExpect {
            status { isOk() }
            jsonPath("$.droppedPictureIds") { value(contains(id)) }
        }
        assertEquals(listOf<String?>(null), pictureIds(storedDocument()))
    }

    @Test
    fun `the read answers a picture removed after the save as no picture`() {
        val id = insertPicture(tacticId, author)
        save(publicId, withPictures(id), author).andExpect { status { isOk() } }
        dsl
            .update(CARD_PICTURES)
            .set(CARD_PICTURES.STATE, "removed")
            .set(CARD_PICTURES.REMOVED_REASON, "admin")
            .set(CARD_PICTURES.REMOVED_AT, CARD_PICTURES.CREATED_AT)
            .where(CARD_PICTURES.ID.eq(id))
            .execute()
        assertEquals(0, read(publicId)["pictures"].size())
        assertEquals(0, edit(publicId)["pictures"].size())
        // The document still names it: the editor drops it on load.
        assertEquals(listOf(id), pictureIds(storedDocument()))
    }

    @Test
    fun `a draft is not checked, and the edit answer carries the pictures its cards name`() {
        val pending = insertPicture(tacticId, author)
        val draft =
            """{"tactic":{"document":""" +
                TacticJson.mapper.writeValueAsString(
                    withPictures("p_0000000000000000", pending, pending, "x"),
                ) + "}}"
        mockMvc
            .put("/api/v1/tactics/$publicId/draft") {
                with(member(author))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"revision":0,"draft":$draft}"""
            }.andExpect { status { isOk() } }
        assertEquals(setOf(pending), edit(publicId)["pictures"].propertyNames().toSet())
        assertEquals("pending", row(pending).state)
    }

    // ---- removal (plan 3.4) ----

    @Test
    fun `a save removes attached pictures it no longer names and hands their deletes over`() {
        val dropped = insertPicture(tacticId, author)
        val kept = insertPicture(tacticId, author)
        val waiting = insertPicture(tacticId, author)
        save(publicId, withPictures(dropped, kept), author).andExpect { status { isOk() } }
        assertEquals(emptySet(), jobs())

        save(publicId, withPictures(null, kept), author).andExpect { status { isOk() } }
        val row = row(dropped)
        assertEquals("removed", row.state)
        assertEquals("deleted", row.removedReason)
        assertNotNull(row.removedAt)
        assertEquals(tacticId, row.tacticId)
        assertEquals("attached", row(kept).state)
        // A pending upload the document never named waits for the cleanup.
        assertEquals("pending", row(waiting).state)
        assertEquals(setOf("$dropped.delete.job"), jobs())
        // The local store deletes at once.
        assertFalse(stored(row.storageKey!!))
        assertFalse(stored(row.thumbKey!!))
        assertTrue(stored(row(kept).storageKey!!))
    }

    @Test
    fun `a refused save removes nothing`() {
        val attached = insertPicture(tacticId, author)
        save(publicId, withPictures(attached), author).andExpect { status { isOk() } }
        refused(withPictures(null, "p_0000000000000000"))
        assertEquals("attached", row(attached).state)
        assertEquals(emptySet(), jobs())
    }

    @Test
    fun `a tactic delete removes its pictures and empties their link`() {
        val attached = insertPicture(tacticId, author)
        save(publicId, withPictures(attached), author).andExpect { status { isOk() } }
        val pending = insertPicture(tacticId, author)
        val alreadyRemoved = insertPicture(tacticId, author, state = "removed")

        mockMvc
            .delete("/api/v1/tactics/$publicId") {
                with(member(author))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }

        for (id in listOf(attached, pending)) {
            val row = row(id)
            assertEquals("removed", row.state, id)
            assertEquals("deleted", row.removedReason, id)
            assertNull(row.tacticId, id)
            assertEquals(author, row.ownerId, id)
            assertFalse(stored(row.storageKey!!), id)
        }
        assertEquals("orphan", row(alreadyRemoved).removedReason)
        assertEquals(setOf("$attached.delete.job", "$pending.delete.job"), jobs())
    }

    @Test
    fun `a job that cannot be written after the commit is logged by the exception class only`(output: CapturedOutput) {
        val attached = insertPicture(tacticId, author)
        save(publicId, withPictures(attached), author).andExpect { status { isOk() } }
        // A file where the temporary folder should be: every spool write fails.
        Files.createDirectories(spool)
        Files.write(spool.resolve(CardPictureSpool.TMP), byteArrayOf())

        mockMvc
            .delete("/api/v1/tactics/$publicId") {
                with(member(author))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }

        assertEquals(emptySet(), jobs())
        assertTrue("jobs not written" in output.all, output.all)
        // No message and no stack: a path names the spool and the picture.
        assertFalse(spool.toString() in output.all, output.all)
        assertFalse(attached in output.all, output.all)
        assertFalse("\tat " in output.all, output.all)
    }

    @Test
    fun `a withdrawal removes every picture the member owns`() {
        val attached = insertPicture(tacticId, author)
        save(publicId, withPictures(attached), author).andExpect { status { isOk() } }
        val pending = insertPicture(tacticId, author)
        val othersTactic = tacticId(createTactic(other))
        val othersPicture = insertPicture(othersTactic, other)

        accounts.withdraw(author)

        for (id in listOf(attached, pending)) {
            val row = row(id)
            assertEquals("removed", row.state, id)
            assertEquals("deleted", row.removedReason, id)
            assertNull(row.tacticId, id)
            assertNull(row.ownerId, id)
        }
        assertEquals("pending", row(othersPicture).state)
        assertEquals(setOf("$attached.delete.job", "$pending.delete.job"), jobs())
    }

    @Test
    fun `a tactic delete and a withdrawal lock the tactic before its pictures, as a save does`() {
        val attached = insertPicture(tacticId, author)
        save(publicId, withPictures(attached), author).andExpect { status { isOk() } }
        assertTacticLockedFirst(attached) {
            mockMvc
                .delete("/api/v1/tactics/$publicId") {
                    with(member(author))
                    with(mockMvc.withCsrf())
                }.andExpect { status { isNoContent() } }
        }
        assertEquals("removed", row(attached).state)

        val publicId2 = createTactic(author)
        val attached2 = insertPicture(tacticId(publicId2), author)
        save(publicId2, withPictures(attached2), author).andExpect { status { isOk() } }
        assertTacticLockedFirst(attached2) { accounts.withdraw(author) }
        assertEquals("removed", row(attached2).state)
    }

    // ---- quotas (spec 6.5 limits) ----

    @Test
    fun `a save over the tactic's attached quota is refused at the first card over it`() {
        val ids = (0..TacticLimits.PICTURES_PER_TACTIC).map { insertPicture(tacticId, author) }
        val errors = refused(withPictures(*ids.toTypedArray()))
        assertEquals(
            listOf("pictureQuota" to "/tactic/document/parties/0/steps/${TacticLimits.PICTURES_PER_TACTIC}/picture/id"),
            errors,
        )
        save(publicId, withPictures(*ids.dropLast(1).toTypedArray()), author).andExpect { status { isOk() } }
    }

    @Test
    fun `a tactic already over the quota still saves and loses pictures, and only adding is refused`() {
        // Made-up rows: a tactic saved under the old, larger limit.
        val held = (0..TacticLimits.PICTURES_PER_TACTIC + 1).map { insertPicture(tacticId, author, state = "attached") }
        save(publicId, withPictures(*held.toTypedArray()), author).andExpect { status { isOk() } }
        save(publicId, withPictures(*held.drop(1).toTypedArray()), author).andExpect { status { isOk() } }
        assertEquals("removed", row(held.first()).state)
        val added = insertPicture(tacticId, author)
        assertEquals(
            listOf("pictureQuota" to "/tactic/document/parties/0/steps/${held.size - 1}/picture/id"),
            refused(withPictures(*held.drop(1).toTypedArray(), added)),
        )
    }

    @Test
    fun `a new picture on a card before the held ones is counted after them`() {
        val step0 = "/tactic/document/parties/0/steps/0/picture/id"
        // The tactic's limit: five held, a sixth on the first card.
        val held = (1..TacticLimits.PICTURES_PER_TACTIC).map { insertPicture(tacticId, author, state = "attached") }
        val added = insertPicture(tacticId, author)
        assertEquals(listOf("pictureQuota" to step0), refused(withPictures(added, *held.toTypedArray())))

        // The member's count: other tactics' pictures and two held fill it but one.
        dsl.deleteFrom(CARD_PICTURES).execute()
        val elsewhere = tacticId(createTactic(author))
        repeat(
            TacticLimits.PICTURES_PER_MEMBER - 2,
        ) { insertPicture(elsewhere, author, state = "attached", files = false) }
        val two = (1..2).map { insertPicture(tacticId, author, state = "attached") }
        val third = insertPicture(tacticId, author)
        assertEquals(listOf("pictureQuota" to step0), refused(withPictures(third, *two.toTypedArray())))

        // The member's bytes: a held picture fills them, a new byte before it is over.
        dsl.deleteFrom(CARD_PICTURES).execute()
        insertPicture(elsewhere, author, state = "attached", bytes = TacticLimits.PICTURE_BYTES_PER_MEMBER - 1000)
        val heavy = insertPicture(tacticId, author, state = "attached", bytes = 1000)
        val light = insertPicture(tacticId, author, bytes = 1)
        assertEquals(listOf("pictureQuota" to step0), refused(withPictures(light, heavy)))
    }

    @Test
    fun `a save over the member's attached count or bytes is refused`() {
        val elsewhere = tacticId(createTactic(author))
        insertPicture(elsewhere, author, state = "attached", bytes = TacticLimits.PICTURE_BYTES_PER_MEMBER - 1000)
        val fits = insertPicture(tacticId, author, bytes = 1000)
        val over = insertPicture(tacticId, author, bytes = 1)
        assertEquals(
            listOf("pictureQuota" to "/tactic/document/parties/0/steps/1/picture/id"),
            refused(withPictures(fits, over)),
        )
        save(publicId, withPictures(fits), author).andExpect { status { isOk() } }

        // The count: removed and pending pictures do not count.
        dsl.deleteFrom(CARD_PICTURES).execute()
        repeat(
            TacticLimits.PICTURES_PER_MEMBER - 1,
        ) { insertPicture(elsewhere, author, state = "attached", files = false) }
        insertPicture(elsewhere, author, state = "removed")
        insertPicture(elsewhere, author)
        val last = insertPicture(tacticId, author)
        val oneMore = insertPicture(tacticId, author)
        assertEquals(
            listOf("pictureQuota" to "/tactic/document/parties/0/steps/1/picture/id"),
            refused(withPictures(last, oneMore)),
        )
        save(publicId, withPictures(last), author).andExpect { status { isOk() } }
    }

    @Test
    fun `an upload over the tactic's pending quota or the hourly limit is 429 and writes nothing`() {
        storeDraft(
            *Array(TacticLimits.PENDING_PICTURES_PER_TACTIC) {
                insertPicture(tacticId, author, createdAgo = Duration.ofHours(2))
            },
        )
        upload().andExpect { problem(429, "pictureQuota") }
        assertEquals(TacticLimits.PENDING_PICTURES_PER_TACTIC, dsl.fetchCount(CARD_PICTURES))

        dsl.deleteFrom(CARD_PICTURES).execute()
        // Every upload of the last hour counts, whatever became of it; a fork's copies do not.
        repeat(TacticLimits.PICTURE_UPLOADS_PER_HOUR - 1) {
            insertPicture(null, author, state = "removed", createdAgo = Duration.ofMinutes(30))
        }
        insertPicture(null, author, state = "removed", createdAgo = Duration.ofMinutes(61))
        insertPicture(tacticId, author, state = "attached", sourceId = "p_0000000000000000")
        upload().andExpect { status { isCreated() } }
        upload().andExpect { problem(429, "pictureHourly") }
        assertEquals(TacticLimits.PICTURE_UPLOADS_PER_HOUR + 2, dsl.fetchCount(CARD_PICTURES))
    }

    @Test
    fun `a picture swapped for the next one leaves the tactic's pending count once the draft drops it`() {
        repeat(TacticLimits.PENDING_PICTURES_PER_TACTIC) {
            storeDraft(uploaded())
        }
        upload().andExpect { status { isCreated() } }
    }

    @Test
    fun `after a save the next upload fits`() {
        val ids = List(TacticLimits.PENDING_PICTURES_PER_TACTIC) { uploaded() }
        storeDraft(*ids.toTypedArray())
        upload().andExpect { problem(429, "pictureQuota") }
        // The save keeps one card and clears the draft: the other four are named nowhere.
        save(publicId, withPictures(ids.last()), author).andExpect { status { isOk() } }
        upload().andExpect { status { isCreated() } }
    }

    @Test
    fun `pending pictures the document names count toward the tactic's quota`() {
        val ids = List(TacticLimits.PENDING_PICTURES_PER_TACTIC) { insertPicture(tacticId, author) }
        // A document that names pending pictures: the tactic was saved before they were attached.
        val document = TacticJson.mapper.writeValueAsString(withPictures(*ids.toTypedArray()))
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf(document))
            .where(TACTICS.ID.eq(tacticId))
            .execute()
        upload().andExpect { problem(429, "pictureQuota") }
    }

    @Test
    fun `pending pictures no draft names still count toward the member's quota`() {
        repeat(TacticLimits.PICTURES_PER_MEMBER) {
            insertPicture(tacticId, author, createdAgo = Duration.ofHours(2), files = false)
        }
        upload().andExpect { problem(429, "pictureQuota") }
    }

    @Test
    fun `the member's pending pictures over all tactics are held to the count and the bytes`() {
        val elsewhere = tacticId(createTactic(author))
        repeat(TacticLimits.PICTURES_PER_MEMBER - 1) {
            val tactic = if (it % 2 == 0) tacticId else elsewhere
            insertPicture(tactic, author, createdAgo = Duration.ofHours(2), files = false)
        }
        // Attached and removed pictures are not pending.
        insertPicture(elsewhere, author, state = "attached")
        insertPicture(elsewhere, author, state = "removed")
        upload().andExpect { status { isCreated() } }
        upload().andExpect { problem(429, "pictureQuota") }

        dsl.deleteFrom(CARD_PICTURES).execute()
        val nearlyAll = TacticLimits.PICTURE_BYTES_PER_MEMBER - 1
        insertPicture(elsewhere, author, bytes = nearlyAll, createdAgo = Duration.ofHours(2))
        upload().andExpect { status { isCreated() } }
        upload().andExpect { problem(429, "pictureQuota") }
    }

    @Test
    fun `a member at the attached quota can still upload`() {
        val elsewhere = tacticId(createTactic(author))
        repeat(TacticLimits.PICTURES_PER_MEMBER) {
            insertPicture(elsewhere, author, state = "attached", createdAgo = Duration.ofHours(2), files = false)
        }
        upload().andExpect { status { isCreated() } }
    }

    @Test
    fun `an upload counts again under the member's lock, so a place taken meanwhile refuses it`() {
        val executor = Executors.newSingleThreadExecutor()
        try {
            var running: Future<ResultActionsDsl>? = null
            TransactionTemplate(transactionManager).executeWithoutResult {
                pictures.lockUploads(author)
                // The check before the decode passes; the one under the lock must see these rows.
                running = executor.submit(Callable { upload() })
                awaitLockWait("the upload never waited for the member's lock")
                repeat(TacticLimits.PICTURES_PER_MEMBER) {
                    insertPicture(tacticId, author, createdAgo = Duration.ofHours(2), files = false)
                }
            }
            running!!.get(30, TimeUnit.SECONDS).andExpect { problem(429, "pictureQuota") }
        } finally {
            executor.shutdownNow()
        }
        assertEquals(TacticLimits.PICTURES_PER_MEMBER, dsl.fetchCount(CARD_PICTURES))
    }

    @Test
    fun `two uploads at once for the member's last place write one and leave nothing of the other`() {
        repeat(TacticLimits.PICTURES_PER_MEMBER - 1) {
            insertPicture(tacticId, author, createdAgo = Duration.ofHours(2), files = false)
        }
        val start = CountDownLatch(1)
        val executor = Executors.newFixedThreadPool(2)
        val responses =
            try {
                val runs =
                    List(2) {
                        executor.submit(
                            Callable {
                                start.await()
                                upload().andReturn().response
                            },
                        )
                    }
                start.countDown()
                runs.map { it.get(30, TimeUnit.SECONDS) }
            } finally {
                executor.shutdownNow()
            }
        assertEquals(listOf(201, 429), responses.map { it.status }.sorted())
        val written = body(responses.single { it.status == 201 })["id"].asString()
        assertEquals(TacticLimits.PICTURES_PER_MEMBER, dsl.fetchCount(CARD_PICTURES))
        // Only the written picture's files: the refused one left none in the spool or the store.
        val spooled = filesIn(spool).map { it.fileName.toString() }
        assertTrue(spooled.all { it.startsWith(written) }, spooled.toString())
        val keys = listOf(row(written).storageKey!!, row(written).thumbKey!!)
        assertEquals(keys.size, filesIn(objects.resolve("user/card-pictures")).size)
        assertTrue(keys.all(::stored))
    }

    @Test
    fun `no upload or save deletes a picture`() {
        val attached = insertPicture(tacticId, author)
        save(publicId, withPictures(attached), author).andExpect { status { isOk() } }
        val ids = List(TacticLimits.PENDING_PICTURES_PER_TACTIC) { uploaded() }
        storeDraft(ids.first())
        save(publicId, withPictures(attached, ids.last()), author).andExpect { status { isOk() } }
        uploaded()

        assertEquals(TacticLimits.PENDING_PICTURES_PER_TACTIC + 2, dsl.fetchCount(CARD_PICTURES))
        assertEquals(0, dsl.fetchCount(CARD_PICTURES, CARD_PICTURES.STATE.eq("removed")))
        assertTrue(jobs().none { it.endsWith(".delete.job") }, jobs().toString())
        for (id in ids) assertTrue(stored(row(id).storageKey!!), id)
    }

    @Test
    fun `a refused upload never reads the file`() {
        val file = UnreadFile()
        upload(file, tactic = "AAAAAAAAAAAAAAAAAAAAAA").andExpect { problem(404, "tacticNotFound") }
        storeDraft(
            *Array(TacticLimits.PENDING_PICTURES_PER_TACTIC) {
                insertPicture(tacticId, author, createdAgo = Duration.ofHours(2))
            },
        )
        upload(file).andExpect { problem(429, "pictureQuota") }
        dsl.deleteFrom(CARD_PICTURES).execute()
        repeat(TacticLimits.PICTURE_UPLOADS_PER_HOUR) {
            insertPicture(null, author, state = "removed", createdAgo = Duration.ofMinutes(30))
        }
        upload(file).andExpect { problem(429, "pictureHourly") }
        assertFalse(file.read)
    }

    @Test
    fun `every upload attempt counts toward the hourly limit, refused ones too`() {
        // A file the codec refuses costs a decode too; it must not be free to repeat.
        repeat(TacticLimits.PICTURE_UPLOADS_PER_HOUR) {
            upload("not a picture".toByteArray()).andExpect { problem(400, "pictureFormat") }
        }
        upload().andExpect { problem(429, "pictureHourly") }
        assertEquals(0, dsl.fetchCount(CARD_PICTURES))
    }

    // ---- fork (plan 7) ----

    @Test
    fun `a fork copies the pictures into new rows of the member, rewrites the IDs and hands the copies over`() {
        val first = insertPicture(tacticId, author, sha256 = "b".repeat(64))
        val second = insertPicture(tacticId, author)
        save(publicId, withPictures(first, null, second), author).andExpect { status { isOk() } }
        setVisibility(publicId, Visibility.LINK)

        val answer = fork(publicId, other)
        assertEquals(0, answer["droppedPictures"].asInt())
        val forkId = tacticId(answer["publicId"].asString())
        val copies = pictureIds(storedDocument(forkId))
        assertEquals(3, copies.size)
        assertNull(copies[1])
        for ((copy, source) in listOf(copies[0]!! to first, copies[2]!! to second)) {
            assertNotEquals(source, copy)
            val row = row(copy)
            val from = row(source)
            assertEquals(forkId, row.tacticId)
            assertEquals(other, row.ownerId)
            assertEquals("attached", row.state)
            assertEquals(source, row.sourcePictureId)
            assertEquals(from.contentSha256, row.contentSha256)
            assertEquals(from.bytes, row.bytes)
            assertNotEquals(from.storageKey, row.storageKey)
            assertNotEquals(from.thumbKey, row.thumbKey)
            // The local store copies at once.
            assertTrue(stored(row.storageKey!!))
            assertTrue(stored(row.thumbKey!!))
            assertNotNull(row.storedAt)
        }
        assertEquals(setOf("${copies[0]}.copy.job", "${copies[2]}.copy.job"), jobs())
        assertEquals(
            setOf(copies[0], copies[2]),
            read(answer["publicId"].asString(), other)["pictures"].propertyNames().toSet(),
        )

        // A fork of the fork points at the first upload of the family.
        val third = insertMember("picture-rows-third")
        setVisibility(answer["publicId"].asString(), Visibility.LINK)
        val again = fork(answer["publicId"].asString(), third)
        val againIds = pictureIds(storedDocument(tacticId(again["publicId"].asString())))
        assertEquals(first, row(againIds[0]!!).sourcePictureId)
    }

    @Test
    fun `a fork leaves out removed pictures and those over the member's quota, and counts the latter`() {
        val kept = insertPicture(tacticId, author)
        val gone = insertPicture(tacticId, author)
        save(publicId, withPictures(kept, gone), author).andExpect { status { isOk() } }
        dsl
            .update(CARD_PICTURES)
            .set(CARD_PICTURES.STATE, "removed")
            .set(CARD_PICTURES.REMOVED_REASON, "admin")
            .set(CARD_PICTURES.REMOVED_AT, CARD_PICTURES.CREATED_AT)
            .where(CARD_PICTURES.ID.eq(gone))
            .execute()
        setVisibility(publicId, Visibility.PUBLIC)

        val full = tacticId(createTactic(other))
        insertPicture(full, other, state = "attached", bytes = TacticLimits.PICTURE_BYTES_PER_MEMBER)
        val answer = fork(publicId, other)
        assertEquals(1, answer["droppedPictures"].asInt())
        assertEquals(listOf(null, null), pictureIds(storedDocument(tacticId(answer["publicId"].asString()))))
        assertEquals(
            0,
            dsl.fetchCount(CARD_PICTURES, CARD_PICTURES.OWNER_ID.eq(other).and(CARD_PICTURES.TACTIC_ID.ne(full))),
        )
        assertEquals(emptySet(), jobs())
    }

    // ---- helpers ----

    /** One party whose cards have these pictures (null: a card without one). */
    private fun withPictures(vararg ids: String?): TacticDocument =
        TacticSamples.document(
            listOf(
                TacticSamples.party(
                    steps = ids.mapIndexed { index, id -> TacticSamples.card("s$index", picture = id) },
                ),
            ),
        )

    private fun pictureIds(document: TacticDocument): List<String?> =
        document.parties
            .single()
            .steps
            .map { (it as Step.Card).picture?.id }

    private fun storedDocument(id: Long = tacticId): TacticDocument =
        TacticJson.mapper.readValue(
            dsl.fetchValue(TACTICS.DOCUMENT, TACTICS.ID.eq(id))!!.data(),
            TacticDocument::class.java,
        )

    private fun refused(document: TacticDocument): List<Pair<String, String>> {
        val response =
            save(publicId, document, author)
                .andExpect { problem(400, "tacticRejected") }
                .andReturn()
                .response
        return body(response)["errors"].values().map { it["reason"].asString() to it["path"].asString() }
    }

    private fun read(
        publicId: String,
        who: Long = author,
    ): JsonNode =
        body(
            mockMvc
                .get("/api/v1/tactics/$publicId") { with(member(who)) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response,
        )

    private fun edit(publicId: String): JsonNode =
        body(
            mockMvc
                .get("/api/v1/tactics/$publicId/edit") { with(member(author)) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response,
        )

    private fun fork(
        publicId: String,
        who: Long,
    ): JsonNode =
        body(
            mockMvc
                .post("/api/v1/tactics/$publicId/fork") {
                    with(member(who))
                    with(mockMvc.withCsrf())
                }.andExpect { status { isCreated() } }
                .andReturn()
                .response,
        )

    /**
     * Holds the lock a save takes first, on the tactic of [picture], while [action] runs on another
     * thread; once it waits, the picture must still be free to lock, the save's next step. Otherwise
     * a save and [action] could each hold what the other waits for (40P01).
     */
    private fun assertTacticLockedFirst(
        picture: String,
        action: () -> Unit,
    ) {
        val tactic = row(picture).tacticId!!
        val executor = Executors.newSingleThreadExecutor()
        try {
            var running: Future<*>? = null
            TransactionTemplate(transactionManager).executeWithoutResult {
                dsl
                    .select(TACTICS.ID)
                    .from(TACTICS)
                    .where(TACTICS.ID.eq(tactic))
                    .forUpdate()
                    .fetch()
                running = executor.submit(Runnable { action() })
                awaitLockWait("the action never waited for the tactic")
                val free =
                    dsl
                        .select(CARD_PICTURES.ID)
                        .from(CARD_PICTURES)
                        .where(CARD_PICTURES.ID.eq(picture))
                        .forUpdate()
                        .skipLocked()
                        .fetch(CARD_PICTURES.ID)
                assertEquals(listOf(picture), free, "the picture was locked before the tactic")
            }
            running!!.get(30, TimeUnit.SECONDS)
        } finally {
            executor.shutdownNow()
        }
    }

    private fun filesIn(folder: Path): List<Path> =
        Files.walk(folder).use { paths -> paths.filter(Files::isRegularFile).toList() }

    /** An upload that is accepted; its picture ID. */
    private fun uploaded(): String =
        body(upload().andExpect { status { isCreated() } }.andReturn().response)["id"].asString()

    /** Stores a draft whose cards name [ids], as the editor's autosave does. */
    private fun storeDraft(vararg ids: String) {
        val draft = """{"tactic":{"document":${TacticJson.mapper.writeValueAsString(withPictures(*ids))}}}"""
        mockMvc
            .put("/api/v1/tactics/$publicId/draft") {
                with(member(author))
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = """{"revision":${revision(publicId)},"draft":$draft}"""
            }.andExpect { status { isOk() } }
    }

    private fun upload(bytes: ByteArray = TestPictures.png(TestPictures.solid(20, 20, Color.GREEN))) =
        upload(MockMultipartFile("file", "a.png", "image/png", bytes))

    private fun upload(
        file: MockMultipartFile,
        tactic: String = publicId,
    ) = mockMvc.multipart("/api/v1/tactics/$tactic/pictures") {
        file(file)
        with(member(author))
        with(mockMvc.withCsrf())
    }
}

/** A picture part that notes whether anything read its bytes. */
private class UnreadFile : MockMultipartFile("file", "a.png", "image/png", TestPictures.PNG_SIGNATURE) {
    var read = false

    override fun getBytes(): ByteArray {
        read = true
        return super.getBytes()
    }

    override fun getInputStream(): InputStream {
        read = true
        return super.getInputStream()
    }
}
