package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.BossArtKind
import mollu.archive.assets.BossArtPicture
import mollu.archive.assets.BossArtUpload
import mollu.archive.assets.BossInsaneArt
import mollu.archive.assets.BossLobbyBackground
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.EventMainPicture
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.TestPng
import mollu.archive.assets.TestWebp
import mollu.archive.basedata.BaseDataCli
import mollu.archive.basedata.BaseDataCommand
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.records.BossesRecord
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_LOBBY_BACKGROUNDS
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import kotlin.io.path.deleteExisting
import kotlin.io.path.writeBytes
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The My tactics card's boss pictures in two steps (spec 11.1): the upload from a made-up local
 * folder (tiny PNG files, no game image) into a temporary local folder store, then the server fill
 * against the test database's made-up bosses alpha, bravo and charlie.
 */
class BossArtFillTest : BaseDataDbTest() {
    @Autowired
    lateinit var filler: BossArtFiller

    @TempDir
    lateinit var root: Path

    @TempDir
    lateinit var folder: Path

    lateinit var store: LocalFolderAssetStore

    private val lines = mutableListOf<String>()

    @BeforeEach
    fun bosses() {
        store = LocalFolderAssetStore(root)
        lines.clear()
        runImport()
    }

    /**
     * The made-up folder: each picture as its file name (with one unrelated file), and the pictures,
     * pinned by the WebP the upload stores.
     */
    private fun folder(
        kind: BossArtKind,
        vararg places: Pair<String, String?>,
    ): List<BossArtPicture> {
        folder.resolve("other.png").writeBytes(TestPng.bytes(9))
        return places.mapIndexed { index, (bossKey, terrain) ->
            val bytes = TestPng.bytes(index + 20)
            val picture = BossArtPicture(kind, bossKey, terrain, sha256(EventMainPicture.banner(bytes)))
            folder.resolve(picture.fileName).writeBytes(bytes)
            picture
        }
    }

    private fun sha256(bytes: ByteArray) = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun upload(
        kind: BossArtKind,
        pictures: List<BossArtPicture>,
    ) = BossArtUpload.run(kind, folder, store, { lines += it }, pictures)

    private fun row(key: String): BossesRecord = dsl.selectFrom(BOSSES).where(BOSSES.KEY.eq(key)).fetchSingle()

    private fun lobbyKeys(): Map<Pair<String, String>, String?> =
        dsl.selectFrom(BOSS_LOBBY_BACKGROUNDS).fetch().associate { (it.bossKey!! to it.terrain!!) to it.storageKey }

    @Test
    fun `the Insane art goes under bosses-banner-insane and the fill records it on the boss`() {
        val pictures = folder(BossArtKind.INSANE, "alpha" to null, "bravo" to null)
        assertEquals(0, upload(BossArtKind.INSANE, pictures), lines.toString())
        val keys = store.list(AssetPrefixes.BOSS_INSANE).sorted()
        assertEquals(
            listOf("bosses/banner-insane/alpha-", "bosses/banner-insane/bravo-"),
            keys.map { it.substringBeforeLast('-') + "-" },
        )
        assertTrue(keys.all { AssetKeys.matchesContent(it, store.read(it)!!) }, keys.toString())

        val result = filler.run(BossArtKind.INSANE, store, pictures)

        assertEquals(listOf(0, 2, 1), listOf(result.exitCode, result.filled, result.noSource), result.toString())
        for (bossKey in listOf("alpha", "bravo")) {
            val row = row(bossKey)
            assertTrue(row.insaneKey!!.startsWith("bosses/banner-insane/$bossKey-"), row.insaneKey)
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.insaneSourceUrl)
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.insaneCopiedFrom)
            assertNull(row.bannerKey, "the banner is another picture")
        }
        assertNull(row("charlie").insaneKey)
        assertEquals(2, filler.run(BossArtKind.INSANE, store, pictures).unchanged)

        // Uploading the same files again writes nothing new.
        lines.clear()
        assertEquals(0, upload(BossArtKind.INSANE, pictures))
        assertEquals(2, lines.count { "already in" in it }, lines.toString())
    }

    @Test
    fun `the old png beside the webp does not stop the fill, which moves the row to the webp`() {
        val pictures = folder(BossArtKind.INSANE, "alpha" to null)
        val old = AssetKeys.uiIcon(AssetPrefixes.BOSS_INSANE, "alpha", TestPng.bytes(20))
        store.put(old, TestPng.bytes(20), "image/png")
        dsl.execute("update bosses set insane_key = '$old' where key = 'alpha'")
        assertEquals(0, upload(BossArtKind.INSANE, pictures), lines.toString())
        val webp = pictures.single().key(EventMainPicture.banner(TestPng.bytes(20)))
        assertEquals(listOf(old, webp).sorted(), store.list(AssetPrefixes.BOSS_INSANE).sorted())

        val result = filler.run(BossArtKind.INSANE, store, pictures)

        assertEquals(listOf(0, 1), listOf(result.exitCode, result.filled), result.toString())
        assertEquals(webp, row("alpha").insaneKey)
        assertTrue(old.endsWith(".png") && webp.endsWith(".webp"))
    }

    @Test
    fun `a lobby background goes in its boss's folder and the fill makes one row per boss and terrain`() {
        val pictures =
            folder(BossArtKind.LOBBY_BG, "alpha" to "street", "alpha" to "indoor", "bravo" to "outdoor")
        assertEquals(0, upload(BossArtKind.LOBBY_BG, pictures), lines.toString())
        val keys = store.list(AssetPrefixes.BOSS_LOBBY_BG).sorted()
        assertEquals(
            listOf("bosses/lobby-bg/alpha/indoor", "bosses/lobby-bg/alpha/street", "bosses/lobby-bg/bravo/outdoor"),
            keys.map { it.substringBeforeLast('-') },
        )
        // Nothing of the Insane kind is touched.
        assertEquals(emptyList(), store.list(AssetPrefixes.BOSS_INSANE))

        val result = filler.run(BossArtKind.LOBBY_BG, store, pictures)

        // 3 bosses times 3 terrains: 3 filled, 6 without a picture.
        assertEquals(listOf(0, 3, 6), listOf(result.exitCode, result.filled, result.noSource), result.toString())
        val rows = lobbyKeys()
        assertEquals(setOf("alpha" to "street", "alpha" to "indoor", "bravo" to "outdoor"), rows.keys)
        assertTrue(rows.getValue("alpha" to "street")!!.startsWith("bosses/lobby-bg/alpha/street-"))
        assertEquals(3, filler.run(BossArtKind.LOBBY_BG, store, pictures).unchanged)
        assertNull(row("alpha").insaneKey)
    }

    @Test
    fun `the upload refuses a changed, too large or missing file and writes nothing`() {
        val pictures = folder(BossArtKind.LOBBY_BG, "alpha" to "street", "bravo" to "outdoor")
        folder.resolve("bravo-outdoor.png").writeBytes(TestPng.bytes(3))

        assertEquals(1, upload(BossArtKind.LOBBY_BG, pictures))
        assertTrue(lines.single().contains("bravo-outdoor.png was changed"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.BOSS_LOBBY_BG))

        folder.resolve("alpha-street.png").writeBytes(ByteArray(BossArtKind.MAX_BYTES.toBytes().toInt() + 1))
        lines.clear()
        assertEquals(1, upload(BossArtKind.LOBBY_BG, pictures))
        assertTrue(lines.single().contains("larger than"), lines.toString())

        folder.resolve("alpha-street.png").deleteExisting()
        lines.clear()
        assertEquals(1, upload(BossArtKind.LOBBY_BG, pictures))
        assertTrue(lines.single().contains("alpha-street.png is missing"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.BOSS_LOBBY_BG))
    }

    @Test
    fun `a wrong object, two objects or a picture the code does not know are not recorded`() {
        val pictures = folder(BossArtKind.INSANE, "alpha" to null, "bravo" to null)
        upload(BossArtKind.INSANE, pictures.take(1))
        // The pictures are stored as WebP, so the stray objects are WebP too.
        store.put("bosses/banner-insane/bravo-000000000000.webp", TestWebp.bytes(3), "image/webp")
        store.put(
            AssetKeys.uiIcon(AssetPrefixes.BOSS_INSANE, "charlie", TestWebp.bytes(4), "webp"),
            TestWebp.bytes(4),
            "image/webp",
        )
        val alpha = AssetKeys.uiIcon(AssetPrefixes.BOSS_INSANE, "alpha", TestWebp.bytes(5), "webp")
        store.put(alpha, TestWebp.bytes(5), "image/webp")

        val result = filler.run(BossArtKind.INSANE, store, pictures)

        assertEquals(2, result.exitCode, result.toString())
        assertEquals(
            mapOf(
                "alpha" to StudentIconFailureReason.AMBIGUOUS_FILE,
                "bravo" to StudentIconFailureReason.CONTENT_MISMATCH,
                "charlie" to StudentIconFailureReason.SOURCE_NOT_ALLOWED,
            ),
            result.failures.associate { it.bossKey to it.reason },
        )
        for (key in listOf("alpha", "bravo", "charlie")) assertNull(row(key).insaneKey)
    }

    @Test
    fun `a takedown stops the fill, and a taken down place is never written`() {
        val insane = folder(BossArtKind.INSANE, "alpha" to null, "bravo" to null)
        upload(BossArtKind.INSANE, insane)
        dsl.execute("update bosses set insane_taken_down = true where key = 'bravo'")

        val result = filler.run(BossArtKind.INSANE, store, insane)
        assertEquals(listOf(0, 1, 1), listOf(result.exitCode, result.filled, result.takenDown))
        assertNull(row("bravo").insaneKey)

        // A lobby background taken down before it was ever filled: a row without a key.
        val lobby = folder(BossArtKind.LOBBY_BG, "alpha" to "street", "bravo" to "outdoor")
        upload(BossArtKind.LOBBY_BG, lobby)
        dsl.execute(
            "insert into boss_lobby_backgrounds (boss_key, terrain, taken_down) values ('bravo', 'outdoor', true)",
        )
        val lobbyResult = filler.run(BossArtKind.LOBBY_BG, store, lobby)
        assertEquals(listOf(0, 1, 1), listOf(lobbyResult.exitCode, lobbyResult.filled, lobbyResult.takenDown))
        assertNull(lobbyKeys()["bravo" to "outdoor"])

        // A flag on the Insane prefix stops that fill only; the banners' prefix is another one.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'bosses/banner-insane/', 'test', now())",
        )
        val stopped = filler.run(BossArtKind.INSANE, store, insane)
        assertEquals(1, stopped.exitCode)
        assertTrue("taken down" in stopped.error!!, stopped.error)
        assertEquals(0, filler.run(BossArtKind.LOBBY_BG, store, lobby).exitCode)

        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', 'bosses/', 'test', now())",
        )
        assertEquals(1, filler.run(BossArtKind.LOBBY_BG, store, lobby).exitCode)
    }

    @Test
    fun `the two fills are commands, and the keys keep the kinds and bosses apart`() {
        assertEquals(BaseDataCommand.FILL_BOSS_INSANE, BaseDataCli.parse(arrayOf("fill-boss-insane")))
        assertEquals(BaseDataCommand.FILL_BOSS_LOBBY_BG, BaseDataCli.parse(arrayOf("fill-boss-lobby-bg")))
        assertEquals(setOf("image/png", "image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.BOSS_INSANE])
        assertEquals(setOf("image/png", "image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.BOSS_LOBBY_BG])
        // The banners' prefix is not a prefix of the Insane art's, so their takedowns stay apart.
        assertFalse(AssetPrefixes.BOSS_INSANE.startsWith(AssetPrefixes.BOSS_BANNER))
        assertEquals(AssetPrefixes.BOSS_INSANE, AssetPrefixes.prefixOf("bosses/banner-insane/goz-0123456789ab.png"))

        val street = BossArtPicture(BossArtKind.LOBBY_BG, "goz", "street", "0".repeat(64))
        val key = street.key(TestPng.bytes(1))
        assertTrue(Regex("^bosses/lobby-bg/goz/street-[0-9a-f]{12}\\.webp$").matches(key), key)
        assertTrue(street.isFile(key))
        assertFalse(street.isFile(key.replace("/goz/", "/gozz/")))
        assertFalse(street.isFile(key.replace("/street-", "/outdoor-")))
        assertEquals("goz-street.png", street.fileName)
        assertEquals("goz.png", BossArtPicture(BossArtKind.INSANE, "goz", null, "0".repeat(64)).fileName)
    }

    @Test
    fun `every picture is a distinct place and file`() {
        val insane = BossInsaneArt.entries
        assertEquals(14, insane.size)
        assertEquals(insane.size, insane.map { it.bossKey }.toSet().size)
        val lobby = BossLobbyBackground.entries
        assertEquals(23, lobby.size)
        assertEquals(lobby.size, lobby.map { it.bossKey to it.terrain }.toSet().size)
        assertTrue(lobby.all { Terrain.fromCode(it.terrain) != null })
        val hashes = insane.map { it.sha256 } + lobby.map { it.sha256 }
        assertEquals(hashes.size, hashes.toSet().size)
        assertTrue(hashes.all { it.matches(Regex("[0-9a-f]{64}")) })
        assertTrue(insane.none { it.bossKey == "nightmare" })
        // Every boss with an Insane illustration has a lobby background; the nightmare train has only
        // the background.
        assertEquals(insane.map { it.bossKey }.toSet() + "nightmare", lobby.map { it.bossKey }.toSet())
    }
}
