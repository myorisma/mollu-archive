package mollu.archive.assets

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * What every [AssetStore] does the same way (plan step 4, section 14, test 1). Each store's test
 * extends this class: the local folder ([LocalFolderAssetStoreTest]) and S3 against a fake S3
 * ([S3AssetStoreTest]). No database.
 *
 * Writing a key again with other content is a breach of the store's contract (keys carry a hash
 * of their content, see [AssetStore]); so this class only ever writes a key again with the same
 * content.
 */
abstract class AssetStoreContract {
    /** A new, empty store. Called before each test. */
    abstract fun newStore(): AssetStore

    /**
     * Places an object under any key, past the store's own checks: what Terraform does with the
     * CDN's `errors/not-found.txt`. Lets the tests see that listing keeps to its prefix.
     */
    abstract fun seed(
        key: String,
        bytes: ByteArray,
    )

    lateinit var store: AssetStore

    @BeforeEach
    fun createStore() {
        store = newStore()
    }

    private val icon = "students/icon/91001-0123456789ab.webp"
    private val otherIcon = "students/icon/91002-0123456789ab.webp"

    @Test
    fun `a written key reads back and is listed`() {
        store.put(icon, TestWebp.bytes(91001), WEBP)

        assertContentEquals(TestWebp.bytes(91001), store.read(icon))
        assertEquals(listOf(icon), store.list(AssetPrefixes.STUDENT_ICON))
    }

    @Test
    fun `a missing key reads as null`() {
        assertNull(store.read(icon))
        assertEquals(emptyList(), store.list(AssetPrefixes.STUDENT_ICON))
    }

    @Test
    fun `listing keeps to the prefix`() {
        store.put(otherIcon, TestWebp.bytes(91002), WEBP)
        store.put(icon, TestWebp.bytes(91001), WEBP)
        seed("errors/not-found.txt", "Not found".toByteArray())
        seed("students/portrait/91001-0123456789ab.webp", TestWebp.bytes(91001, 1))

        assertEquals(listOf(icon, otherIcon), store.list(AssetPrefixes.STUDENT_ICON))
        assertEquals(listOf("errors/not-found.txt"), store.list("errors/"))
        assertEquals(
            listOf("students/icon/", "students/icon/", "students/portrait/"),
            store.list("students/").map { it.substringBeforeLast('/') + "/" },
        )
        assertEquals(emptyList(), store.list("events/"))
    }

    @Test
    fun `a deleted key is gone, and deleting a missing key is no error`() {
        store.put(icon, TestWebp.bytes(91001), WEBP)
        store.put(otherIcon, TestWebp.bytes(91002), WEBP)

        store.delete(icon)
        store.delete(icon)
        store.delete("students/icon/91003-0123456789ab.webp")

        assertNull(store.read(icon))
        assertEquals(listOf(otherIcon), store.list(AssetPrefixes.STUDENT_ICON))
    }

    @Test
    fun `metadata put with a key reads back, and a key without any has none`() {
        store.put(icon, TestWebp.bytes(91001), WEBP, mapOf("note" to "test"))
        store.put(otherIcon, TestWebp.bytes(91002), WEBP)

        assertEquals(mapOf("note" to "test"), store.metadata(icon))
        assertEquals(emptyMap(), store.metadata(otherIcon))
        assertNull(store.metadata("students/icon/91003-0123456789ab.webp"))

        store.delete(icon)
        assertNull(store.metadata(icon))
    }

    @Test
    fun `metadata that breaks the rules is refused, and nothing is written`() {
        for (metadata in listOf(mapOf("Note" to "x"), mapOf("note" to ""), mapOf("note" to "한글"))) {
            assertThrows<AssetStoreException>(metadata.toString()) {
                store.put(icon, TestWebp.bytes(91001), WEBP, metadata)
            }
        }
        assertNull(store.read(icon))
    }

    @Test
    fun `writing a key again with the same content keeps it`() {
        store.put(icon, TestWebp.bytes(91001), WEBP)
        store.put(icon, TestWebp.bytes(91001), WEBP)

        assertContentEquals(TestWebp.bytes(91001), store.read(icon))
        assertEquals(listOf(icon), store.list(AssetPrefixes.STUDENT_ICON))
    }

    @Test
    fun `a writable store passes the check and keeps no trace of it`() {
        store.checkWritable(AssetPrefixes.STUDENT_ICON)

        assertEquals(emptyList(), store.list(AssetPrefixes.STUDENT_ICON))
        assertFalse(store.isStopped())
    }

    @Test
    fun `keys that break the key rules are refused by every method`() {
        val bad =
            listOf(
                "",
                "../x.webp",
                "students/icon/../../x.webp",
                "students/icon/./x.webp",
                "/students/icon/x.webp",
                "students//icon/x.webp",
                "students/icon/",
                "Students/icon/x.webp",
                "STOP",
                ".tmp/put-1.part",
                "students/icon/x.webp\u0000",
                "students\\icon\\x.webp",
            )
        for (key in bad) {
            assertThrows<AssetStoreException>(key) { store.put(key, TestWebp.bytes(91001), WEBP) }
            assertThrows<AssetStoreException>(key) { store.read(key) }
            assertThrows<AssetStoreException>(key) { store.delete(key) }
        }
        for (prefix in listOf("students/icon", "/students/", "../", "STOP/", "students//")) {
            assertThrows<AssetStoreException>(prefix) { store.list(prefix) }
            assertThrows<AssetStoreException>(prefix) { store.checkWritable(prefix) }
        }
        assertEquals(emptyList(), store.list(""))
    }

    @Test
    fun `a content type the prefix does not allow is refused, and nothing is written`() {
        for (type in listOf("image/svg+xml", "text/html", "image/png", "image/webp; charset=utf-8", "IMAGE/WEBP")) {
            val error = assertThrows<AssetStoreException>(type) { store.put(icon, TestWebp.bytes(91001), type) }
            assertTrue(AssetPrefixes.STUDENT_ICON in error.message!!, error.message)
        }
        // Prefixes the server may not write at all.
        assertThrows<AssetStoreException> {
            store.put("students/memorial/91001-0123456789ab.webp", TestWebp.bytes(91001), WEBP)
        }
        assertThrows<AssetStoreException> { store.put("errors/not-found.txt", "x".toByteArray(), "text/plain") }
        assertThrows<AssetStoreException> { store.put("x.webp", TestWebp.bytes(91001), WEBP) }

        assertEquals(emptyList(), store.list(""))
    }

    companion object {
        const val WEBP = "image/webp"
    }
}
