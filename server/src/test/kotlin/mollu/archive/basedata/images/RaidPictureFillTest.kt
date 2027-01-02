package mollu.archive.basedata.images

import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi
import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.EventMainPicture
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.RaidPicture
import mollu.archive.assets.RaidPictureHashes
import mollu.archive.assets.RaidPictureKind
import mollu.archive.assets.RaidPictureUpload
import mollu.archive.assets.TestPng
import mollu.archive.assets.TestWebp
import mollu.archive.basedata.BaseDataCli
import mollu.archive.basedata.BaseDataCommand
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.jooq.tables.records.RaidPicturesRecord
import mollu.archive.jooq.tables.references.RAID_PICTURES
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream
import kotlin.io.path.readBytes
import kotlin.io.path.writeBytes
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The 미래시 card pictures in two steps (spec 6.2 `raid_pictures`, 11.1 v1.185): the upload from a
 * made-up local folder (tiny PNG and WebP files, no game image) into a temporary local folder store,
 * then the server fill against the test database. The names are made up too.
 */
class RaidPictureFillTest : BaseDataDbTest() {
    @Autowired
    lateinit var filler: RaidPictureFiller

    @TempDir
    lateinit var root: Path

    @TempDir
    lateinit var folder: Path

    lateinit var store: LocalFolderAssetStore

    private val lines = mutableListOf<String>()

    @BeforeEach
    fun emptyTable() {
        store = LocalFolderAssetStore(root)
        lines.clear()
        dsl.execute("truncate table raid_pictures")
    }

    private fun sha256(bytes: ByteArray) = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    /** Writes each picture's file into the folder and returns the pictures, pinned by what the upload stores. */
    private fun folder(
        kind: RaidPictureKind,
        vararg names: String,
    ): List<RaidPicture> =
        names.mapIndexed { index, name ->
            val webp = kind == RaidPictureKind.MULTI_FLOOR_RAID && name == RaidPictureKind.LOBBY_BG
            val jpeg = kind == RaidPictureKind.DRILL_ENEMY && name == RaidPictureKind.DRILL_GROUND
            val bytes =
                when {
                    webp -> {
                        TestWebp.bytes(index + 1)
                    }

                    // A made-up JPEG: its signature and a few bytes; nothing decodes it.
                    jpeg -> {
                        byteArrayOf(
                            0xFF.toByte(),
                            0xD8.toByte(),
                            0xFF.toByte(),
                            0xE0.toByte(),
                            1,
                            2,
                            3,
                            index.toByte(),
                        )
                    }

                    else -> {
                        TestPng.bytes(index + 20 + kind.ordinal * 10)
                    }
                }
            val convert = RaidPicture(kind, name, "0".repeat(64)).convert
            val picture = RaidPicture(kind, name, sha256(convert?.invoke(bytes) ?: bytes))
            folder.resolve(picture.fileName).writeBytes(bytes)
            picture
        }

    private fun upload(
        kind: RaidPictureKind,
        pictures: List<RaidPicture>,
    ) = RaidPictureUpload.run(kind, folder, store, { lines += it }, pictures)

    private fun row(
        kind: RaidPictureKind,
        name: String,
    ): RaidPicturesRecord? =
        dsl
            .selectFrom(RAID_PICTURES)
            .where(RAID_PICTURES.KIND.eq(kind.value), RAID_PICTURES.NAME.eq(name))
            .fetchOne()

    @Test
    fun `each kind goes under its prefix, the background as WebP, and the fill makes the rows`() {
        val raid = folder(RaidPictureKind.MULTI_FLOOR_RAID, "set", RaidPictureKind.LOBBY_BG)
        val maps = folder(RaidPictureKind.ARENA_MAP, "street_02")
        assertEquals(0, upload(RaidPictureKind.MULTI_FLOOR_RAID, raid), lines.toString())
        assertEquals(0, upload(RaidPictureKind.ARENA_MAP, maps), lines.toString())
        val keys = store.list(AssetPrefixes.MULTI_FLOOR_RAID).sorted()
        assertEquals(
            listOf("multi-floor-raids/lobby-bg webp", "multi-floor-raids/set webp"),
            keys.map { it.substringBeforeLast('-') + " " + it.substringAfterLast('.') },
        )
        assertTrue(keys.all { AssetKeys.matchesContent(it, store.read(it)!!) }, keys.toString())

        val known = mapOf(RaidPictureKind.MULTI_FLOOR_RAID to raid, RaidPictureKind.ARENA_MAP to maps)
        val result = filler.run(store) { known[it].orEmpty() }

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(2, result.filled(RaidPictureKind.MULTI_FLOOR_RAID))
        assertEquals(1, result.filled(RaidPictureKind.ARENA_MAP))
        val bg = assertNotNull(row(RaidPictureKind.MULTI_FLOOR_RAID, RaidPictureKind.LOBBY_BG))
        assertTrue(bg.storageKey!!.startsWith("multi-floor-raids/lobby-bg-") && bg.storageKey!!.endsWith(".webp"))
        assertEquals(ClassImageUpload.RECORDED_SOURCE, bg.sourceUrl)
        assertEquals(ClassImageUpload.RECORDED_SOURCE, bg.copiedFrom)
        assertFalse(bg.takenDown!!)
        assertTrue(row(RaidPictureKind.ARENA_MAP, "street_02")!!.storageKey!!.startsWith("ui/arena-maps/street_02-"))
        assertEquals(1, filler.run(store) { known[it].orEmpty() }.unchanged(RaidPictureKind.ARENA_MAP))

        // Uploading the same files again writes nothing new.
        lines.clear()
        assertEquals(0, upload(RaidPictureKind.MULTI_FLOOR_RAID, raid))
        assertEquals(2, lines.count { "already in" in it }, lines.toString())
    }

    @Test
    fun `the old png beside the webp does not stop the fill, which moves the row to the webp`() {
        val raid = folder(RaidPictureKind.MULTI_FLOOR_RAID, "set")
        val old = AssetKeys.uiIcon(AssetPrefixes.MULTI_FLOOR_RAID, "set", TestPng.bytes(20))
        store.put(old, TestPng.bytes(20), "image/png")
        dsl.execute(
            "insert into raid_pictures (kind, name, storage_key, created_at, updated_at) " +
                "values ('multi-floor-raid', 'set', '$old', now(), now())",
        )
        assertEquals(0, upload(RaidPictureKind.MULTI_FLOOR_RAID, raid), lines.toString())
        val webp = raid.single().key(EventMainPicture.banner(TestPng.bytes(20)))
        assertEquals(listOf(old, webp).sorted(), store.list(AssetPrefixes.MULTI_FLOOR_RAID).sorted())

        val result = filler.run(store) { if (it == RaidPictureKind.MULTI_FLOOR_RAID) raid else emptyList() }

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(1, result.filled(RaidPictureKind.MULTI_FLOOR_RAID))
        assertEquals(webp, row(RaidPictureKind.MULTI_FLOOR_RAID, "set")!!.storageKey)
        assertTrue(old.endsWith(".png") && webp.endsWith(".webp"))
    }

    @Test
    fun `a main story volume banner goes up as lossless WebP at its own size, and the fill records it`() {
        // A made-up 98x34 picture with a transparent corner, no game image.
        val image = BufferedImage(98, 34, BufferedImage.TYPE_INT_ARGB)
        for (y in 0 until 34) {
            for (x in 0 until 98) {
                image.setRGB(
                    x,
                    y,
                    if (x <
                        20
                    ) {
                        0
                    } else {
                        (0xFF shl 24) or (x shl 16) or (y shl 8) or 0x40
                    },
                )
            }
        }
        val png = ByteArrayOutputStream().also { ImageIO.write(image, "png", it) }.toByteArray()
        folder.resolve("vol-9.png").writeBytes(png)
        val webp = EventMainPicture.lossless(png)
        val pictures = listOf(RaidPicture(RaidPictureKind.MAIN_VOLUME, "vol-9", sha256(webp)))
        assertEquals("vol-9.png", pictures.single().fileName)

        assertEquals(0, upload(RaidPictureKind.MAIN_VOLUME, pictures), lines.toString())

        val key = store.list(AssetPrefixes.MAIN_VOLUME).single()
        assertTrue(Regex("^stories/main-volume/vol-9-[0-9a-f]{12}\\.webp$").matches(key), key)
        assertTrue(store.read(key)!!.contentEquals(webp), "the same bytes every run")
        val reader = WebPImageReaderSpi().createReaderInstance(null)
        reader.input = MemoryCacheImageInputStream(ByteArrayInputStream(webp))
        val decoded = reader.read(0)
        assertEquals(listOf(98, 34), listOf(decoded.width, decoded.height))
        for ((x, y) in listOf(0 to 0, 19 to 33, 20 to 0, 97 to 33, 50 to 17)) {
            val expected = image.getRGB(x, y)
            val actual = decoded.getRGB(x, y)
            // Lossless: every colour the same, and the corner still transparent.
            if (expected ushr 24 ==
                0
            ) {
                assertEquals(0, actual ushr 24, "($x, $y)")
            } else {
                assertEquals(expected, actual, "($x, $y)")
            }
        }

        val result = filler.run(store) { if (it == RaidPictureKind.MAIN_VOLUME) pictures else emptyList() }

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(1, result.filled(RaidPictureKind.MAIN_VOLUME))
        assertEquals(key, row(RaidPictureKind.MAIN_VOLUME, "vol-9")!!.storageKey)
        assertEquals(RaidPictureKind.MAIN_VOLUME, RaidPictureKind.of("main-volume"))
        assertEquals(setOf("image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.MAIN_VOLUME])
    }

    @Test
    fun `a treasure picture goes up flat under events treasure as lossy WebP, and the fill records it`() {
        val pictures = folder(RaidPictureKind.TREASURE, "840-3x2-board", "840-3x2-icon")
        assertEquals("840-3x2-board.png", pictures.first().fileName)

        assertEquals(0, upload(RaidPictureKind.TREASURE, pictures), lines.toString())

        val keys = store.list(AssetPrefixes.TREASURE).sorted()
        assertEquals(2, keys.size, keys.toString())
        val treasureKey = Regex("^events/treasure/840-3x2-(board|icon)-[0-9a-f]{12}\\.webp$")
        assertTrue(keys.all { treasureKey.matches(it) }, "$keys")
        val stored = store.read(keys.first())!!
        assertEquals("RIFF", String(stored, 0, 4))
        assertEquals("WEBP", String(stored, 8, 4))
        // The icon encoding (lossy q95, sharp YUV), not the banner or the lossless one.
        val source = folder.resolve(pictures.first().fileName).readBytes()
        assertContentEquals(EventMainPicture.icon(source), stored)
        assertFalse(EventMainPicture.banner(source).contentEquals(stored))

        val result = filler.run(store) { if (it == RaidPictureKind.TREASURE) pictures else emptyList() }

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(2, result.filled(RaidPictureKind.TREASURE))
        assertEquals(keys.first(), row(RaidPictureKind.TREASURE, "840-3x2-board")!!.storageKey)
        assertEquals(RaidPictureKind.TREASURE, RaidPictureKind.of("treasure"))
        assertEquals(setOf("image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.TREASURE])
    }

    @Test
    fun `a tall boss picture goes up flat under bosses portrait as lossy WebP, and the fill records it`() {
        val pictures = folder(RaidPictureKind.BOSS_PORTRAIT, "binah")
        assertEquals("binah.png", pictures.single().fileName)

        assertEquals(0, upload(RaidPictureKind.BOSS_PORTRAIT, pictures), lines.toString())

        val key = store.list(AssetPrefixes.BOSS_PORTRAIT).single()
        assertTrue(Regex("^bosses/portrait/binah-[0-9a-f]{12}\\.webp$").matches(key), key)
        val stored = store.read(key)!!
        assertEquals("RIFF", String(stored, 0, 4))
        assertEquals("WEBP", String(stored, 8, 4))

        val result = filler.run(store) { if (it == RaidPictureKind.BOSS_PORTRAIT) pictures else emptyList() }

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(1, result.filled(RaidPictureKind.BOSS_PORTRAIT))
        assertEquals(key, row(RaidPictureKind.BOSS_PORTRAIT, "binah")!!.storageKey)
        assertEquals(RaidPictureKind.BOSS_PORTRAIT, RaidPictureKind.of("boss-portrait"))
    }

    @Test
    fun `the drill ground goes up as the JPEG it is, next to the drill enemies`() {
        val drills = folder(RaidPictureKind.DRILL_ENEMY, "escort", RaidPictureKind.DRILL_GROUND)
        assertEquals(0, upload(RaidPictureKind.DRILL_ENEMY, drills), lines.toString())
        assertEquals(
            listOf("enemies/drill/escort png", "enemies/drill/ground jpg"),
            store.list(AssetPrefixes.DRILL_ENEMY).sorted().map {
                it.substringBeforeLast('-') + " " + it.substringAfterLast('.')
            },
        )
        val result = filler.run(store) { if (it == RaidPictureKind.DRILL_ENEMY) drills else emptyList() }
        assertEquals(0, result.exitCode, result.toString())
        assertEquals(2, result.filled(RaidPictureKind.DRILL_ENEMY))
        val ground = assertNotNull(row(RaidPictureKind.DRILL_ENEMY, RaidPictureKind.DRILL_GROUND))
        assertTrue(ground.storageKey!!.startsWith("enemies/drill/ground-") && ground.storageKey!!.endsWith(".jpg"))

        // A PNG where the JPEG belongs is refused before anything is written.
        lines.clear()
        folder.resolve("ground.jpg").writeBytes(TestPng.bytes(7))
        val png =
            listOf(RaidPicture(RaidPictureKind.DRILL_ENEMY, RaidPictureKind.DRILL_GROUND, sha256(TestPng.bytes(7))))
        assertEquals(1, upload(RaidPictureKind.DRILL_ENEMY, png))
        assertTrue(lines.any { "is not an JPG file" in it }, lines.toString())
    }

    @Test
    fun `the upload refuses a PNG where the WebP belongs and a missing file`() {
        folder(RaidPictureKind.MULTI_FLOOR_RAID, RaidPictureKind.LOBBY_BG)
        folder.resolve("lobby-bg.webp").writeBytes(TestPng.bytes(5))
        val png =
            listOf(RaidPicture(RaidPictureKind.MULTI_FLOOR_RAID, RaidPictureKind.LOBBY_BG, sha256(TestPng.bytes(5))))

        assertEquals(1, upload(RaidPictureKind.MULTI_FLOOR_RAID, png))
        assertTrue(lines.single().contains("not an WEBP file"), lines.toString())

        lines.clear()
        assertEquals(
            1,
            upload(
                RaidPictureKind.DRILL_ENEMY,
                listOf(RaidPicture(RaidPictureKind.DRILL_ENEMY, "escort", "0".repeat(64))),
            ),
        )
        assertTrue(lines.single().contains("escort.png is missing"), lines.toString())
        assertEquals(emptyList(), store.list(AssetPrefixes.MULTI_FLOOR_RAID) + store.list(AssetPrefixes.DRILL_ENEMY))
    }

    @Test
    fun `a wrong object, two objects or a name the code does not know are not recorded`() {
        val enemies = folder(RaidPictureKind.DRILL_ENEMY, "shooting", "defense")
        upload(RaidPictureKind.DRILL_ENEMY, enemies.take(1))
        store.put("enemies/drill/defense-000000000000.png", TestPng.bytes(3), "image/png")
        store.put(
            AssetKeys.uiIcon(AssetPrefixes.DRILL_ENEMY, "escort", TestPng.bytes(4)),
            TestPng.bytes(4),
            "image/png",
        )
        store.put(
            AssetKeys.uiIcon(AssetPrefixes.DRILL_ENEMY, "shooting", TestPng.bytes(6)),
            TestPng.bytes(6),
            "image/png",
        )

        val result = filler.run(store) { if (it == RaidPictureKind.DRILL_ENEMY) enemies else emptyList() }

        assertEquals(2, result.exitCode, result.toString())
        assertEquals(
            mapOf(
                "defense" to StudentIconFailureReason.CONTENT_MISMATCH,
                "escort" to StudentIconFailureReason.SOURCE_NOT_ALLOWED,
                "shooting" to StudentIconFailureReason.AMBIGUOUS_FILE,
            ),
            result.failures.associate { it.name to it.reason },
        )
        assertEquals(0, dsl.fetchCount(RAID_PICTURES))
    }

    @Test
    fun `a takedown flag stops its kind only, and a taken down row is never written`() {
        val rules = folder(RaidPictureKind.TIMEATTACK_RULE, "timeattackgeas_icon_fake_a", "timeattackgeas_icon_fake_b")
        val maps = folder(RaidPictureKind.ARENA_MAP, "obscured")
        upload(RaidPictureKind.TIMEATTACK_RULE, rules)
        upload(RaidPictureKind.ARENA_MAP, maps)
        dsl.execute(
            "insert into raid_pictures (kind, name, taken_down, created_at, updated_at) " +
                "values ('timeattack-rule', 'timeattackgeas_icon_fake_b', true, now(), now())",
        )
        val known = mapOf(RaidPictureKind.TIMEATTACK_RULE to rules, RaidPictureKind.ARENA_MAP to maps)

        val result = filler.run(store) { known[it].orEmpty() }
        assertEquals(0, result.exitCode, result.toString())
        assertEquals(
            listOf(1, 1),
            listOf(result.filled(RaidPictureKind.TIMEATTACK_RULE), result.takenDown(RaidPictureKind.TIMEATTACK_RULE)),
        )
        assertNull(row(RaidPictureKind.TIMEATTACK_RULE, "timeattackgeas_icon_fake_b")!!.storageKey)

        dsl.execute("truncate table raid_pictures")
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'ui/timeattack-rules/', 'test', now())",
        )
        val stopped = filler.run(store) { known[it].orEmpty() }
        assertEquals(1, stopped.exitCode)
        assertTrue("taken down" in stopped.error(RaidPictureKind.TIMEATTACK_RULE)!!)
        assertEquals(1, stopped.filled(RaidPictureKind.ARENA_MAP), "the other kinds still run")
        assertNull(row(RaidPictureKind.TIMEATTACK_RULE, "timeattackgeas_icon_fake_a"))
    }

    @Test
    fun `the fill is a command, and the keys keep the kinds and names apart`() {
        assertEquals(BaseDataCommand.FILL_RAID_PICTURES, BaseDataCli.parse(arrayOf("fill-raid-pictures")))
        assertEquals(setOf("image/png", "image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.MULTI_FLOOR_RAID])
        assertEquals(setOf("image/png", "image/webp"), AssetPrefixes.contentTypes[AssetPrefixes.ARENA_MAP])
        assertEquals(setOf("image/png", "image/jpeg"), AssetPrefixes.contentTypes[AssetPrefixes.DRILL_ENEMY])
        assertEquals(
            "ground.jpg",
            RaidPicture(RaidPictureKind.DRILL_ENEMY, RaidPictureKind.DRILL_GROUND, "0".repeat(64)).fileName,
        )
        assertEquals(RaidPictureKind.ARENA_MAP, RaidPictureKind.of("arena-map"))
        assertNull(RaidPictureKind.of("arena"))

        val map = RaidPicture(RaidPictureKind.ARENA_MAP, "street_02", "0".repeat(64))
        val key = map.key(TestPng.bytes(1))
        assertTrue(Regex("^ui/arena-maps/street_02-[0-9a-f]{12}\\.webp$").matches(key), key)
        assertTrue(map.isFile(key))
        assertFalse(map.isFile(key.replace("/street_02-", "/street_03-")))
        assertEquals("street_02", RaidPicture.nameOf(RaidPictureKind.ARENA_MAP, key))
        assertNull(RaidPicture.nameOf(RaidPictureKind.DRILL_ENEMY, key))
        assertEquals("street_02.png", map.fileName)
        assertEquals(
            "lobby-bg.webp",
            RaidPicture(RaidPictureKind.MULTI_FLOOR_RAID, "lobby-bg", "0".repeat(64)).fileName,
        )
    }

    @Test
    fun `every pinned picture is a distinct file, and the rule icons and maps are the ones the cards use`() {
        val all = RaidPictureKind.entries.flatMap { it.pictures }
        assertEquals(listOf(4, 5, 57, 14, 7, 56, 14), RaidPictureKind.entries.map { it.pictures.size })
        assertEquals(all.size, all.map { it.sha256 }.toSet().size)
        // Seven treasures of four events, each with its board picture and its icon.
        val treasures = RaidPictureKind.TREASURE.pictures.map { it.name }
        assertTrue(treasures.all { RaidPictureKind.TREASURE_NAME.matches(it) }, "$treasures")
        assertEquals(28, treasures.count { it.endsWith("-board") })
        assertTrue(all.all { it.sha256.matches(Regex("[0-9a-f]{64}")) })
        assertEquals(
            setOf("chokmah", "set", "tiphareth", RaidPictureKind.LOBBY_BG),
            RaidPictureHashes.MULTI_FLOOR_RAID.keys,
        )
        assertEquals(
            setOf("shooting", "destruction", "defense", "escort", RaidPictureKind.DRILL_GROUND),
            RaidPictureHashes.DRILL_ENEMY.keys,
        )
        assertTrue(RaidPictureHashes.TIMEATTACK_RULE.keys.all { it.startsWith("timeattackgeas_icon_") })
        assertTrue(RaidPictureHashes.TIMEATTACK_RULE.keys.none { "_terrain_" in it || "_armortype_" in it })
        val mapKeys =
            listOf("indoor", "outdoor", "street").flatMap { p -> (1..4).map { "${p}_0$it" } } +
                RaidPictureKind.ARENA_OBSCURED + RaidPictureKind.ARENA_TILE
        assertEquals(mapKeys.toSet(), RaidPictureHashes.ARENA_MAP.keys)
        assertEquals(
            setOf("vol-4", "vol-5", "vol-6", "part2-prologue", "part2-vol-1", "part2-vol-2", "part2-vol-3"),
            RaidPictureHashes.MAIN_VOLUME.keys,
        )
        assertEquals(
            setOf(
                "binah",
                "chesed",
                "shirokuro",
                "hieronymus",
                "kaiten",
                "perorodzilla",
                "hod",
                "goz",
                "gregorius",
                "hovercraft",
                "kurokage",
                "geburah",
                "yesod",
                "drumbarka",
            ),
            RaidPictureHashes.BOSS_PORTRAIT.keys,
        )
    }
}
