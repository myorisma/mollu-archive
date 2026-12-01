package mollu.archive.assets

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.createDirectories
import kotlin.io.path.createFile
import kotlin.io.path.exists
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.readBytes
import kotlin.io.path.writeBytes
import kotlin.io.path.writeText
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue

/** The local folder store: the shared contract, then its own layout (plan step 4, section 14, test 1). */
class LocalFolderAssetStoreTest : AssetStoreContract() {
    @TempDir
    lateinit var root: Path

    override fun newStore(): AssetStore = LocalFolderAssetStore(root)

    override fun seed(
        key: String,
        bytes: ByteArray,
    ) {
        val file = root.resolve("objects").resolve(key)
        file.parent.createDirectories()
        file.writeBytes(bytes)
    }

    private val icon = "students/icon/91001-0123456789ab.webp"

    @Test
    fun `objects live under objects and the temporary folder is left empty`() {
        store.put(icon, TestWebp.bytes(91001), WEBP)
        store.put("students/icon/91002-0123456789ab.webp", TestWebp.bytes(91002), WEBP)
        store.checkWritable(AssetPrefixes.STUDENT_ICON)

        assertContentEquals(
            TestWebp.bytes(91001),
            root.resolve("objects/students/icon/91001-0123456789ab.webp").readBytes(),
        )
        assertEquals(emptyList(), root.resolve(".tmp").listDirectoryEntries())
        assertEquals(
            setOf("objects", ".tmp"),
            Files
                .list(root)
                .use { s ->
                    s.map { it.fileName.toString() }.toList()
                }.toSet(),
        )
    }

    @Test
    fun `metadata lives under metadata, outside the served folder, and goes with its object`() {
        store.put(icon, TestWebp.bytes(91001), WEBP, mapOf("note" to "test"))

        assertEquals(
            "note=test\n",
            root.resolve("metadata/students/icon/91001-0123456789ab.webp").readBytes().decodeToString(),
        )
        assertEquals(listOf(icon), store.list(""))

        store.delete(icon)
        assertFalse(root.resolve("metadata/students/icon/91001-0123456789ab.webp").exists())
    }

    @Test
    fun `the store is stopped only while a STOP file is in its root`() {
        assertFalse(store.isStopped())

        root.resolve("STOP").createFile()
        assertTrue(store.isStopped())
        // Not a key, so it cannot be read or served either.
        assertThrows<AssetStoreException> { store.read("STOP") }

        Files.delete(root.resolve("STOP"))
        assertFalse(store.isStopped())
        // A STOP inside objects/ is no mark.
        seed("stop", byteArrayOf(1))
        assertFalse(store.isStopped())
    }

    @Test
    fun `listing never shows STOP or the temporary folder`() {
        root.resolve("STOP").writeText("taken down")
        root.resolve(".tmp").createDirectories()
        root.resolve(".tmp/put-1.part").writeBytes(TestWebp.bytes(91001))
        store.put(icon, TestWebp.bytes(91001), WEBP)
        // A file under objects/ whose name is no key (made by hand) is not listed either.
        seed("students/icon/91002-0123456789ab.webp", TestWebp.bytes(91002))
        Files.write(root.resolve("objects/students/icon/Upper.webp"), byteArrayOf(1))

        assertEquals(
            listOf(icon, "students/icon/91002-0123456789ab.webp"),
            store.list(""),
        )
    }

    @Test
    fun `a root that is a file is not writable`(
        @TempDir folder: Path,
    ) {
        val file = folder.resolve("not-a-folder")
        file.writeText("x")
        val store = LocalFolderAssetStore(file)

        val error = assertThrows<AssetStoreException> { store.checkWritable(AssetPrefixes.STUDENT_ICON) }
        assertTrue("not-a-folder" in error.message!!, error.message)
        assertThrows<AssetStoreException> { store.put(icon, TestWebp.bytes(91001), WEBP) }
        assertEquals(emptyList(), store.list(AssetPrefixes.STUDENT_ICON))
    }

    @Test
    fun `the store opens from the setting, with or without the trailing slash`() {
        val location = "file:" + root.toString().replace('\\', '/')
        for (store in listOf(location, "$location/", root.toUri().toString()).map {
            AssetStores.open(AssetsProperties(store = it))
        }) {
            assertIs<LocalFolderAssetStore>(store)
            store.put(icon, TestWebp.bytes(91001), WEBP)
            assertEquals(listOf(icon), store.list(AssetPrefixes.STUDENT_ICON))
        }
        assertTrue(root.resolve("objects/students/icon/91001-0123456789ab.webp").exists())
    }
}
