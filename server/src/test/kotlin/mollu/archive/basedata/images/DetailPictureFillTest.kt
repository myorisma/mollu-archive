package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.ClassImageUpload
import mollu.archive.assets.DetailPicture
import mollu.archive.assets.DetailPictureKind
import mollu.archive.assets.DetailPictureUpload
import mollu.archive.assets.EnemyPictureHashes
import mollu.archive.assets.EnemyPictureUpload
import mollu.archive.assets.EventMainPicture
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.PickupPictureUpload
import mollu.archive.assets.TestPng
import mollu.archive.assets.TestWebp
import mollu.archive.basedata.BaseDataCli
import mollu.archive.basedata.BaseDataCommand
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.jooq.tables.records.DetailPicturesRecord
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.nio.file.Path
import java.security.MessageDigest
import java.util.HexFormat
import javax.imageio.ImageIO
import kotlin.io.path.writeBytes
import kotlin.io.path.writeText
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The student detail pictures in two steps (Step 12 plan A8, `detail_pictures`): the upload from a
 * made-up local folder (tiny PNG files, no game image) into a temporary local folder store, then the
 * server fill against the test database. The codes are made up too.
 */
class DetailPictureFillTest : BaseDataDbTest() {
    @Autowired
    lateinit var filler: DetailPictureFiller

    @TempDir
    lateinit var root: Path

    @TempDir
    lateinit var folder: Path

    lateinit var store: LocalFolderAssetStore

    private val lines = mutableListOf<String>()

    /** One made-up code per kind, in the shape of the kind's code. */
    private val codes =
        mapOf(
            DetailPictureKind.SCHOOL to "FakeSchool",
            DetailPictureKind.WEAPON to "Fake_Weapon_01",
            DetailPictureKind.SKILL to "Fake_SkillIcon_01",
            DetailPictureKind.EQUIPMENT to "Hat_T10",
            DetailPictureKind.GEAR to "91001",
            DetailPictureKind.GIFT to "99001",
            DetailPictureKind.REWARD_ITEM to "99002",
            DetailPictureKind.REWARD_EQUIPMENT to "99003",
            DetailPictureKind.REWARD_CURRENCY to "99004",
            DetailPictureKind.REWARD_FURNITURE to "99005",
            DetailPictureKind.RAID_GRADE to "gold",
            DetailPictureKind.BOSS_SKILL to "fake_boss_skill_01",
            DetailPictureKind.ENEMY to "fake_enemy-01",
            DetailPictureKind.PICKUP to "1000001-10001",
        )

    @BeforeEach
    fun emptyTable() {
        store = LocalFolderAssetStore(root)
        lines.clear()
        dsl.execute("truncate table detail_pictures, operation_flags")
    }

    private fun sha256(bytes: ByteArray) = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    /** Writes each picture's file into the folder and returns the pictures, pinned by what the upload stores. */
    private fun folder(
        kind: DetailPictureKind,
        vararg codes: String,
    ): List<DetailPicture> =
        codes.mapIndexed { index, code ->
            val bytes = TestPng.bytes(index + 20 + kind.ordinal * 10)
            val convert = DetailPicture(kind, code, "0".repeat(64)).convert
            val picture = DetailPicture(kind, code, sha256(convert?.invoke(bytes) ?: bytes))
            folder.resolve(picture.fileName).writeBytes(bytes)
            picture
        }

    private fun upload(
        kind: DetailPictureKind,
        pictures: List<DetailPicture>,
    ) = if (kind == DetailPictureKind.ENEMY) {
        // The enemy pictures have their own upload (mollu enemy-pictures); the made-up codes are lower case.
        EnemyPictureUpload.run(folder, store, { lines += it }, pictures.associate { it.code to it.sha256 })
    } else if (kind == DetailPictureKind.PICKUP) {
        PickupPictureUpload.run(folder, store, { lines += it }, pictures)
    } else {
        DetailPictureUpload.run(kind, folder, store, { lines += it }, pictures)
    }

    private fun row(
        kind: DetailPictureKind,
        code: String,
    ): DetailPicturesRecord? =
        dsl
            .selectFrom(DETAIL_PICTURES)
            .where(DETAIL_PICTURES.KIND.eq(kind.value), DETAIL_PICTURES.CODE.eq(code))
            .fetchOne()

    @Test
    fun `every kind goes under its own prefix, and the fill makes its row with the code as SchaleDB spells it`() {
        val known = DetailPictureKind.entries.associateWith { folder(it, codes.getValue(it)) }
        for ((kind, pictures) in known) assertEquals(0, upload(kind, pictures), lines.toString())

        val result = filler.run(store) { known.getValue(it) }

        assertEquals(0, result.exitCode, result.toString())
        for (kind in DetailPictureKind.entries) {
            assertEquals(1, result.filled(kind), kind.value)
            val code = codes.getValue(kind)
            val row = assertNotNull(row(kind, code), kind.value)
            val key = row.storageKey!!
            // A kind with a WebP setting stores its PNG as WebP (banner WebP plan, 6); the others the PNG.
            val ending = if (kind.webp != null) "webp" else "png"
            assertTrue(Regex("^${kind.prefix}${code.lowercase()}-[0-9a-f]{12}\\.$ending$").matches(key), key)
            assertEquals(listOf(key), store.list(kind.prefix))
            assertTrue(AssetKeys.matchesContent(key, store.read(key)!!))
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.sourceUrl)
            assertEquals(ClassImageUpload.RECORDED_SOURCE, row.copiedFrom)
            assertFalse(row.takenDown!!)
        }
        assertEquals(1, filler.run(store) { known.getValue(it) }.unchanged(DetailPictureKind.SKILL))

        // Uploading the same files again writes nothing new.
        lines.clear()
        assertEquals(0, upload(DetailPictureKind.WEAPON, known.getValue(DetailPictureKind.WEAPON)))
        assertEquals(1, lines.count { "already in" in it }, lines.toString())
    }

    @Test
    fun `a kind without pins uploads nothing, and a file not in the pins is never uploaded`() {
        for (kind in DetailPictureKind.entries) {
            folder(kind, codes.getValue(kind))
            lines.clear()
            assertEquals(1, upload(kind, emptyList()), kind.value)
            assertTrue("add the SHA-256 pins first" in lines.single(), lines.toString())
        }

        val pinned = folder(DetailPictureKind.GIFT, "99001")
        folder.resolve("99001.png").writeBytes(TestPng.bytes(3))
        lines.clear()
        assertEquals(1, upload(DetailPictureKind.GIFT, pinned))
        assertTrue("was changed" in lines.single(), lines.toString())
        assertEquals(emptyList(), DetailPictureKind.entries.flatMap { store.list(it.prefix) })
    }

    @Test
    fun `a wrong object, two objects or a code the code does not know are not recorded`() {
        val weapons = folder(DetailPictureKind.WEAPON, "Fake_Weapon_01", "Fake_Weapon_02")
        upload(DetailPictureKind.WEAPON, weapons.take(1))
        // The weapons are stored as WebP, so the stray objects are WebP too.
        store.put("students/weapon/fake_weapon_02-000000000000.webp", TestWebp.bytes(3), "image/webp")
        store.put(
            AssetKeys.uiIcon(AssetPrefixes.STUDENT_WEAPON, "fake_weapon_03", TestWebp.bytes(4), "webp"),
            TestWebp.bytes(4),
            "image/webp",
        )
        store.put(
            AssetKeys.uiIcon(AssetPrefixes.STUDENT_WEAPON, "fake_weapon_01", TestWebp.bytes(6), "webp"),
            TestWebp.bytes(6),
            "image/webp",
        )

        val result = filler.run(store) { if (it == DetailPictureKind.WEAPON) weapons else emptyList() }

        assertEquals(2, result.exitCode, result.toString())
        assertEquals(
            mapOf(
                "Fake_Weapon_02" to StudentIconFailureReason.CONTENT_MISMATCH,
                "fake_weapon_03" to StudentIconFailureReason.SOURCE_NOT_ALLOWED,
                "Fake_Weapon_01" to StudentIconFailureReason.AMBIGUOUS_FILE,
            ),
            result.failures.associate { it.code to it.reason },
        )
        assertEquals(0, dsl.fetchCount(DETAIL_PICTURES))
    }

    @Test
    fun `a taken down row is never written, and a takedown flag stops its kind only`() {
        val skills = folder(DetailPictureKind.SKILL, "Fake_SkillIcon_01", "Fake_SkillIcon_02")
        val schools = folder(DetailPictureKind.SCHOOL, "FakeSchool")
        upload(DetailPictureKind.SKILL, skills)
        upload(DetailPictureKind.SCHOOL, schools)
        dsl.execute(
            "insert into detail_pictures (kind, code, taken_down, created_at, updated_at) " +
                "values ('skill', 'Fake_SkillIcon_02', true, now(), now())",
        )
        val known = mapOf(DetailPictureKind.SKILL to skills, DetailPictureKind.SCHOOL to schools)

        val result = filler.run(store) { known[it].orEmpty() }
        assertEquals(0, result.exitCode, result.toString())
        assertEquals(
            listOf(1, 1),
            listOf(result.filled(DetailPictureKind.SKILL), result.takenDown(DetailPictureKind.SKILL)),
        )
        assertNull(row(DetailPictureKind.SKILL, "Fake_SkillIcon_02")!!.storageKey)

        dsl.execute("truncate table detail_pictures")
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'students/skill-icon/', 'test', now())",
        )
        val stopped = filler.run(store) { known[it].orEmpty() }
        assertEquals(1, stopped.exitCode)
        assertTrue("taken down" in stopped.error(DetailPictureKind.SKILL)!!)
        assertEquals(1, stopped.filled(DetailPictureKind.SCHOOL), "the other kinds still run")
        assertNull(row(DetailPictureKind.SKILL, "Fake_SkillIcon_01"))
    }

    @Test
    fun `a taken down row spelled in another case does not take the key of the pinned code`() {
        val skills = folder(DetailPictureKind.SKILL, "Fake_SkillIcon_01")
        upload(DetailPictureKind.SKILL, skills)
        dsl.execute(
            "insert into detail_pictures (kind, code, taken_down, created_at, updated_at) " +
                "values ('skill', 'FAKE_SKILLICON_01', true, now(), now())",
        )

        val result = filler.run(store) { if (it == DetailPictureKind.SKILL) skills else emptyList() }

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(1, result.filled(DetailPictureKind.SKILL), result.toString())
        assertEquals(1, result.takenDown(DetailPictureKind.SKILL), result.toString())
        assertNotNull(row(DetailPictureKind.SKILL, "Fake_SkillIcon_01")!!.storageKey)
        assertNull(row(DetailPictureKind.SKILL, "FAKE_SKILLICON_01")!!.storageKey)
    }

    @Test
    fun `a row with an older key gets the new key`() {
        val weapons = folder(DetailPictureKind.WEAPON, "Fake_Weapon_01")
        upload(DetailPictureKind.WEAPON, weapons)
        val old = "students/weapon/fake_weapon_01-000000000000.png"
        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, source_url, copied_from, created_at, updated_at) " +
                "values ('weapon', 'Fake_Weapon_01', '$old', '${ClassImageUpload.RECORDED_SOURCE}', " +
                "'${ClassImageUpload.RECORDED_SOURCE}', now(), now())",
        )

        val result = filler.run(store) { if (it == DetailPictureKind.WEAPON) weapons else emptyList() }

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(1, result.filled(DetailPictureKind.WEAPON))
        assertEquals(
            store.list(DetailPictureKind.WEAPON.prefix),
            listOf(row(DetailPictureKind.WEAPON, "Fake_Weapon_01")!!.storageKey),
        )
    }

    @Test
    fun `a takedown flag on a parent prefix stops every kind under it`() {
        val known = DetailPictureKind.entries.associateWith { folder(it, codes.getValue(it)) }
        for ((kind, pictures) in known) upload(kind, pictures)
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'items/', 'test', now())",
        )

        val result = filler.run(store) { known.getValue(it) }

        assertEquals(1, result.exitCode, result.toString())
        val items =
            DetailPictureKind.entries.filter { it.prefix.startsWith("items/") }.toSet()
        assertEquals(7, items.size)
        for (kind in DetailPictureKind.entries) {
            if (kind in items) {
                assertTrue("taken down" in result.error(kind)!!, kind.value)
                assertNull(row(kind, codes.getValue(kind)), kind.value)
            } else {
                assertNull(result.error(kind), kind.value)
                assertEquals(1, result.filled(kind), kind.value)
            }
        }
    }

    @Test
    fun `a stray key under a prefix is left alone`() {
        val gifts = folder(DetailPictureKind.GIFT, "99001")
        upload(DetailPictureKind.GIFT, gifts)
        store.put("items/gift/99001.png", TestPng.bytes(5), "image/png")

        val result = filler.run(store) { if (it == DetailPictureKind.GIFT) gifts else emptyList() }

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(1, result.filled(DetailPictureKind.GIFT))
        assertEquals(emptyList(), result.failures)
        val key = row(DetailPictureKind.GIFT, "99001")!!.storageKey!!
        assertTrue(Regex("^items/gift/99001-[0-9a-f]{12}\\.webp$").matches(key), key)
    }

    @Test
    fun `the prefixes take PNG (and WebP, pickup JPEG), the codes keep their shape, and the fill is a command`() {
        assertEquals(BaseDataCommand.FILL_DETAIL_PICTURES, BaseDataCli.parse(arrayOf("fill-detail-pictures")))
        assertEquals(
            listOf(
                "ui/school/",
                "students/weapon/",
                "students/skill-icon/",
                "items/equipment/",
                "items/gear/",
                "items/gift/",
                "items/reward/item/",
                "items/reward/equipment/",
                "items/reward/currency/",
                "items/reward/furniture/",
                "ui/raid-grade/",
                "bosses/skill-icon/",
                "enemies/icon/",
                "recruitment/pickup/",
            ),
            DetailPictureKind.entries.map { it.prefix },
        )
        for (kind in DetailPictureKind.entries) {
            // The reward kinds share the items/reward/ prefix, one folder each.
            val prefix = AssetPrefixes.prefixOf("${kind.prefix}x-000000000000.png")
            assertTrue(prefix != null && kind.prefix.startsWith(prefix), kind.value)
            // PNG (the older keys too), WebP for the kinds with a WebP setting and for items/reward/, which the
            // reward kinds share, and the pickup pictures' JPEG files as posted.
            val webp = kind.webp != null || prefix == AssetPrefixes.ITEM_REWARD
            val types =
                setOfNotNull(
                    "image/png",
                    "image/jpeg".takeIf { kind == DetailPictureKind.PICKUP },
                    "image/webp".takeIf { webp },
                )
            assertEquals(types, AssetPrefixes.contentTypes[prefix], kind.value)
            val webpKey = "${kind.prefix}x-000000000000.webp"
            if (webp) {
                AssetPrefixes.checkContentType(webpKey, "image/webp")
            } else {
                assertThrows<AssetStoreException>(kind.value) { AssetPrefixes.checkContentType(webpKey, "image/webp") }
            }
            assertEquals(kind, DetailPictureKind.of(kind.value))
        }
        assertNull(DetailPictureKind.of("items"))

        // The database keeps each kind's keys under its own prefix (V57 detail_pictures_key_check).
        val wrong =
            assertThrows<Exception> {
                dsl.execute(
                    "insert into detail_pictures (kind, code, storage_key, created_at, updated_at) " +
                        "values ('gift', '99001', 'items/gear/99001-000000000000.png', now(), now())",
                )
            }
        assertTrue("detail_pictures_key_check" in wrong.message.orEmpty(), wrong.message)

        val emblem = DetailPicture(DetailPictureKind.SCHOOL, "FakeSchool", "0".repeat(64))
        val key = emblem.key(TestPng.bytes(1))
        assertTrue(Regex("^ui/school/fakeschool-[0-9a-f]{12}\\.png$").matches(key), key)
        assertEquals("FakeSchool.png", emblem.fileName)
        assertTrue(emblem.isFile(key))
        assertFalse(emblem.isFile(key.replace("/fakeschool-", "/fakeschools-")))
        assertEquals("fakeschool", DetailPicture.nameOf(DetailPictureKind.SCHOOL, key))
        assertNull(DetailPicture.nameOf(DetailPictureKind.WEAPON, key))
        // An enemy code may hold a hyphen: the name is all before the hash.
        assertEquals(
            "enemyinfo_fake_pan-pan",
            DetailPicture.nameOf(DetailPictureKind.ENEMY, "enemies/icon/enemyinfo_fake_pan-pan-0123456789ab.png"),
        )
        for ((kind, bad) in listOf(
            DetailPictureKind.EQUIPMENT to "Hat_T11",
            DetailPictureKind.EQUIPMENT to "Hat1",
            DetailPictureKind.GEAR to "0",
            DetailPictureKind.GIFT to "Fake",
            DetailPictureKind.SCHOOL to "Fake_School",
            DetailPictureKind.SKILL to "fake-icon",
            DetailPictureKind.BOSS_SKILL to "Fake_Boss_Skill",
            DetailPictureKind.ENEMY to "EnemyInfo_Fake",
            DetailPictureKind.PICKUP to "1000001",
            DetailPictureKind.PICKUP to "01000001-10001",
        )) {
            assertThrows<IllegalArgumentException>("$kind $bad") { DetailPicture(kind, bad, "0".repeat(64)) }
        }
    }

    @Test
    fun `each kind stores its PNG at the setting design picked for it`() {
        // Design, 2027-01-01 (banner WebP plan, 6.2): q90 for the larger pictures, q95 with sharp YUV for
        // the small flat icons, and the emblems, skill and grade icons and furniture stay PNG.
        val banner = setOf(DetailPictureKind.WEAPON, DetailPictureKind.ENEMY, DetailPictureKind.PICKUP)
        val icon =
            setOf(
                DetailPictureKind.EQUIPMENT,
                DetailPictureKind.GEAR,
                DetailPictureKind.GIFT,
                DetailPictureKind.REWARD_ITEM,
                DetailPictureKind.REWARD_EQUIPMENT,
                DetailPictureKind.REWARD_CURRENCY,
            )
        val png = TestPng.bytes(7)
        for (kind in DetailPictureKind.entries) {
            val stored = DetailPicture(kind, codes.getValue(kind), "0".repeat(64)).convert?.invoke(png)
            val expected =
                when (kind) {
                    in banner -> EventMainPicture.banner(png)
                    in icon -> EventMainPicture.icon(png)
                    else -> null
                }
            assertTrue(stored.contentEquals(expected), kind.value)
            val prefix = AssetPrefixes.prefixOf("${kind.prefix}x-000000000000.png")!!
            val webp = "image/webp" in AssetPrefixes.contentTypes.getValue(prefix)
            // The reward kinds share items/reward/, so the furniture's prefix takes WebP too.
            if (kind != DetailPictureKind.REWARD_FURNITURE) assertEquals(expected != null, webp, kind.value)
        }
        // A pickup JPEG stays the JPEG it is.
        assertNull(DetailPicture.ofFile(DetailPictureKind.PICKUP, "1000001-10001.jpg", "0".repeat(64)).convert)
    }

    @Test
    fun `the old gift png beside its webp is not a second object, and the fill moves the row to the webp`() {
        val gifts = folder(DetailPictureKind.GIFT, "99001")
        val png = TestPng.bytes(20 + DetailPictureKind.GIFT.ordinal * 10)
        val old = AssetKeys.uiIcon(AssetPrefixes.ITEM_GIFT, "99001", png)
        store.put(old, png, "image/png")
        assertEquals(0, upload(DetailPictureKind.GIFT, gifts), lines.toString())
        val webp = gifts.single().key(EventMainPicture.icon(png))
        assertEquals(listOf(old, webp).sorted(), store.list(AssetPrefixes.ITEM_GIFT).sorted())

        val result = filler.run(store) { if (it == DetailPictureKind.GIFT) gifts else emptyList() }

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(emptyList(), result.failures)
        assertEquals(webp, row(DetailPictureKind.GIFT, "99001")!!.storageKey)
    }

    @Test
    fun `the old pickup png beside its webp is not a second object, and the fill moves the row to the webp`() {
        val pickups = folder(DetailPictureKind.PICKUP, "1000001-10001")
        val png = TestPng.bytes(20 + DetailPictureKind.PICKUP.ordinal * 10)
        val old = AssetKeys.uiIcon(AssetPrefixes.RECRUITMENT_PICKUP, "1000001-10001", png)
        store.put(old, png, "image/png")
        dsl.execute(
            "insert into detail_pictures (kind, code, storage_key, created_at, updated_at) " +
                "values ('pickup', '1000001-10001', '$old', now(), now())",
        )
        assertEquals(0, upload(DetailPictureKind.PICKUP, pickups), lines.toString())
        val webp = pickups.single().key(EventMainPicture.banner(png))
        assertEquals(listOf(old, webp).sorted(), store.list(AssetPrefixes.RECRUITMENT_PICKUP).sorted())
        val known = { kind: DetailPictureKind -> if (kind == DetailPictureKind.PICKUP) pickups else emptyList() }

        val result = filler.run(store, known)

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(emptyList(), result.failures)
        assertEquals(1, result.filled(DetailPictureKind.PICKUP))
        assertEquals(webp, row(DetailPictureKind.PICKUP, "1000001-10001")!!.storageKey)
        assertTrue(old.endsWith(".png") && webp.endsWith(".webp"))
    }

    @Test
    fun `a pickup JPEG is filled under its jpg key, and a taken down pickup row or flag keeps it out`() {
        val bytes =
            ByteArrayOutputStream()
                .also { ImageIO.write(BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "jpeg", it) }
                .toByteArray()
        folder.resolve("1000001-10002.jpg").writeBytes(bytes)
        val pickups =
            folder(DetailPictureKind.PICKUP, "1000001-10001") +
                DetailPicture.ofFile(DetailPictureKind.PICKUP, "1000001-10002.jpg", sha256(bytes))
        assertEquals(0, upload(DetailPictureKind.PICKUP, pickups), lines.toString())
        dsl.execute(
            "insert into detail_pictures (kind, code, taken_down, created_at, updated_at) " +
                "values ('pickup', '1000001-10001', true, now(), now())",
        )
        val known = { kind: DetailPictureKind -> if (kind == DetailPictureKind.PICKUP) pickups else emptyList() }

        val result = filler.run(store, known)
        assertEquals(0, result.exitCode, result.toString())
        assertEquals(
            listOf(1, 1),
            listOf(result.filled(DetailPictureKind.PICKUP), result.takenDown(DetailPictureKind.PICKUP)),
        )
        assertEquals(
            "recruitment/pickup/1000001-10002-${sha256(bytes).take(12)}.jpg",
            row(DetailPictureKind.PICKUP, "1000001-10002")!!.storageKey,
        )
        assertNull(row(DetailPictureKind.PICKUP, "1000001-10001")!!.storageKey)

        dsl.execute("truncate table detail_pictures")
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'recruitment/pickup/', 'test', now())",
        )
        assertTrue("taken down" in filler.run(store, known).error(DetailPictureKind.PICKUP)!!)
        assertEquals(0, dsl.fetchCount(DETAIL_PICTURES))
    }

    @Test
    fun `the detail picture upload refuses the enemy kind and points to its own command`() {
        val pictures = folder(DetailPictureKind.ENEMY, codes.getValue(DetailPictureKind.ENEMY))
        assertEquals(1, DetailPictureUpload.run(DetailPictureKind.ENEMY, folder, store, { lines += it }, pictures))
        assertTrue(lines.any { "mollu enemy-pictures" in it }, lines.toString())
        assertEquals(emptyList(), store.list(DetailPictureKind.ENEMY.prefix))
    }

    @Test
    fun `the detail-pictures command itself refuses the enemy kind with the pointer, not the usage`() {
        // main() ends the process, so it runs in a JVM of its own on the test class path. The class
        // path goes in an argument file: on Windows it is longer than a command line may be.
        val java = Path.of(System.getProperty("java.home"), "bin", "java").toString()
        val classPath = root.resolve("classpath.args")
        classPath.writeText("-cp \"" + System.getProperty("java.class.path").replace("\\", "\\\\") + "\"")
        val process =
            ProcessBuilder(
                java,
                "@$classPath",
                "mollu.archive.assets.DetailPictureUploadKt",
                "--kind=enemy",
                "--source=$folder",
                "--store=file:$root/",
            ).redirectErrorStream(true).start()
        val output = process.inputStream.bufferedReader().readText()
        assertEquals(1, process.waitFor(), output)
        assertTrue("mollu enemy-pictures" in output, output)
        assertFalse("Usage:" in output, output)
    }

    @Test
    fun `every kind is pinned and no two codes of a kind share a key`() {
        // Two codes may pin the same bytes: two students can share one weapon picture. Their keys
        // still differ, since the key starts with the code.
        for (kind in DetailPictureKind.entries) {
            val pictures = kind.pictures
            assertTrue(pictures.isNotEmpty(), kind.value)
            assertEquals(pictures.size, pictures.map { it.code.lowercase() }.toSet().size, kind.value)
            assertTrue(pictures.all { Regex("[0-9a-f]{64}").matches(it.sha256) }, kind.value)
        }
        // The approved reward lists (spec 11.1 "Upload list approved"): 191 files, then the event stage
        // rewards' 294 (249 item, 45 equipment).
        assertEquals(
            listOf(93 + 249, 4 + 45, 2, 88, 4),
            listOf(
                DetailPictureKind.REWARD_ITEM,
                DetailPictureKind.REWARD_EQUIPMENT,
                DetailPictureKind.REWARD_CURRENCY,
                DetailPictureKind.REWARD_FURNITURE,
                DetailPictureKind.RAID_GRADE,
            ).map { it.pictures.size },
        )
        val items = DetailPictureKind.REWARD_ITEM.pictures.associate { it.code to it.sha256 }
        val equipment = DetailPictureKind.REWARD_EQUIPMENT.pictures.associate { it.code to it.sha256 }
        assertTrue(items.keys.containsAll(listOf("2", "3000", "4083", "16008", "80000", "80872")))
        assertTrue(equipment.keys.containsAll(listOf("101001", "109004", "501000", "509000")))
        // Not held, so not pinned.
        assertFalse("80141" in items)
        // Ids that share one file are each pinned.
        assertEquals(items.getValue("80000"), items.getValue("80020"))
        // The approved boss skill icon list (spec 11.1 "Boss skill pictures"): 109 files. The 9 of 악몽
        // 열차 are not in it, and two 드럼통 게 skills share one file.
        val bossSkills = DetailPictureKind.BOSS_SKILL.pictures.associate { it.code to it.sha256 }
        assertEquals(109, bossSkills.size)
        assertTrue(bossSkills.keys.none { it.startsWith("skillicon_en0023") })
        assertEquals(bossSkills["skillicon_en0022_1p_exskill03"], bossSkills["skillicon_en0022_2p_exskill01"])
        // The enemy pictures are the upload's 325 pins, by the code in lower case.
        assertEquals(
            EnemyPictureHashes.ICON.mapKeys { it.key.lowercase() },
            DetailPictureKind.ENEMY.pictures.associate { it.code to it.sha256 },
        )
    }
}
