package mollu.archive.assets

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.security.MessageDigest
import java.util.HexFormat
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

/** The key rules and the student icon keys (plan step 4, section 14, test 2). No database. */
class AssetKeysTest {
    @Test
    fun `keys are lowercase paths that cannot leave the store`() {
        for (key in listOf("students/icon/10000-1a2b3c4d5e6f.webp", "errors/not-found.txt", "a", "a_b/c-d/e.f")) {
            assertTrue(AssetKeys.isValidKey(key), key)
            AssetKeys.checkKey(key)
        }
        val bad =
            listOf(
                "",
                "../x",
                "a/../x",
                "a/..b",
                "a/./x",
                "/x",
                "a//x",
                "a/",
                "Students/x",
                "students/X.webp",
                "STOP",
                ".tmp/x",
                "_probe",
                "-x",
                "a b",
                "a\\b",
                "한글",
            )
        for (key in bad) {
            assertFalse(AssetKeys.isValidKey(key), key)
            assertThrows<AssetStoreException>(key) { AssetKeys.checkKey(key) }
        }
    }

    @Test
    fun `prefixes are empty or a key followed by a slash`() {
        for (prefix in listOf("", "students/", "students/icon/")) assertTrue(AssetKeys.isValidPrefix(prefix), prefix)
        for (prefix in listOf("students", "/", "/students/", "students//", "../", "STOP/")) {
            assertFalse(AssetKeys.isValidPrefix(prefix), prefix)
            assertThrows<AssetStoreException>(prefix) { AssetKeys.checkPrefix(prefix) }
        }
    }

    @Test
    fun `a student icon key holds the student and the first 12 hex digits of the SHA-256`() {
        val bytes = TestWebp.bytes(10000)
        val hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

        val key = AssetKeys.studentIcon(10000, bytes)

        assertEquals("students/icon/10000-${hash.take(12)}.webp", key)
        assertTrue(key.startsWith(AssetPrefixes.STUDENT_ICON))
        assertTrue(AssetKeys.isValidKey(key))
        // Same bytes, same key; other bytes, another key.
        assertEquals(key, AssetKeys.studentIcon(10000, TestWebp.bytes(10000)))
        assertNotEquals(key, AssetKeys.studentIcon(10000, TestWebp.bytes(10000, 1)))
    }

    @Test
    fun `a student's icon files are told apart exactly`() {
        val key = AssetKeys.studentIcon(10000, TestWebp.bytes(10000))
        assertTrue(AssetKeys.isStudentIconFile(10000, key))
        assertTrue(AssetKeys.isStudentIconFile(10000, "students/icon/10000-000000000000.webp"))

        assertFalse(AssetKeys.isStudentIconFile(1000, key), "1000 is not 10000")
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/icon/1000-1a2b3c4d5e6f.webp"))
        assertFalse(AssetKeys.isStudentIconFile(10001, key), "another student")
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/icon/10000-1a2b3c4d5e6.webp"), "11 hex digits")
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/icon/10000-1a2b3c4d5e6f0.webp"), "13 hex digits")
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/icon/10000-1A2B3C4D5E6F.webp"), "uppercase hex")
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/icon/10000-1a2b3c4d5e6f.png"))
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/icon/10000.webp"))
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/icon/_probe-10000-1a2b3c4d5e6f.webp"))
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/icon/_probe-1a2b3c"))
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/portrait/10000-1a2b3c4d5e6f.webp"))
        assertFalse(AssetKeys.isStudentIconFile(10000, "students/icon/x/10000-1a2b3c4d5e6f.webp"))
        assertFalse(AssetKeys.isStudentIconFile(10000, "10000-1a2b3c4d5e6f.webp"))
    }

    @Test
    fun `each kind of student picture has its own prefix, and the icon key is unchanged`() {
        val bytes = TestWebp.bytes(10000)
        val hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)).take(12)

        assertEquals(
            mapOf(
                StudentArtKind.ICON to "students/icon/10000-$hash.webp",
                StudentArtKind.COLLECTION to "students/collection/10000-$hash.webp",
                StudentArtKind.PORTRAIT to "students/portrait/10000-$hash.webp",
            ),
            StudentArtKind.entries.associateWith { AssetKeys.studentArt(it, 10000, bytes) },
        )
        assertEquals(AssetKeys.studentArt(StudentArtKind.ICON, 10000, bytes), AssetKeys.studentIcon(10000, bytes))
        assertEquals(listOf("icon", "collection", "portrait"), StudentArtKind.entries.map { it.value })
    }

    @Test
    fun `a student's files of one kind are told apart from other students and other kinds`() {
        for (kind in StudentArtKind.entries) {
            val key = AssetKeys.studentArt(kind, 10000, TestWebp.bytes(10000))

            assertTrue(AssetKeys.isStudentArtFile(kind, 10000, key), key)
            assertFalse(AssetKeys.isStudentArtFile(kind, 1000, key), "1000 is not 10000: $key")
            assertFalse(AssetKeys.isStudentArtFile(kind, 10000, "${kind.prefix}1000-1a2b3c4d5e6f.webp"), kind.value)
            assertFalse(AssetKeys.isStudentArtFile(kind, 10000, "${kind.prefix}_probe-1a2b3c"), kind.value)
            for (other in StudentArtKind.entries - kind) {
                assertFalse(AssetKeys.isStudentArtFile(other, 10000, key), "$key is no ${other.value} file")
            }
        }
    }

    @Test
    fun `each writable prefix names its allowed types`() {
        assertEquals(
            mapOf(
                "students/icon/" to setOf("image/webp"),
                "students/collection/" to setOf("image/webp"),
                "students/portrait/" to setOf("image/webp"),
                "ui/terrain/" to setOf("image/png"),
                "ui/type/" to setOf("image/png"),
                "ui/class/" to setOf("image/png"),
                "ui/sprite/" to setOf("image/png"),
                "ui/coming-soon/" to setOf("video/mp4"),
                "ui/gacha/" to setOf("image/png"),
                "ui/gift-grade/" to setOf("image/png"),
                "ui/icons/terrain-aptitude/" to setOf("image/png"),
                "ui/stack-help/" to setOf("image/png"),
                "brand/" to setOf("image/png", "image/svg+xml"),
                "bosses/banner/" to setOf("image/png", "image/webp"),
                "bosses/banner-insane/" to setOf("image/png", "image/webp"),
                "bosses/lobby-bg/" to setOf("image/png", "image/webp"),
                "bosses/portrait/" to setOf("image/webp"),
                "events/banner/" to setOf("image/png", "image/webp"),
                "events/enter/" to setOf("image/png", "image/webp"),
                "events/main/" to setOf("image/webp"),
                "events/logo/" to setOf("image/png"),
                "events/key-art/" to setOf("image/webp"),
                "multi-floor-raids/" to setOf("image/png", "image/webp"),
                "enemies/drill/" to setOf("image/png", "image/jpeg"),
                "ui/timeattack-rules/" to setOf("image/png"),
                "ui/arena-maps/" to setOf("image/png", "image/webp"),
                "stories/main-volume/" to setOf("image/webp"),
                "stories/main-chapter/" to setOf("image/webp"),
                "events/treasure/" to setOf("image/webp"),
                "ui/school/" to setOf("image/png"),
                "students/weapon/" to setOf("image/png", "image/webp"),
                "students/skill-icon/" to setOf("image/png"),
                "items/equipment/" to setOf("image/png", "image/webp"),
                "items/gear/" to setOf("image/png", "image/webp"),
                "items/gift/" to setOf("image/png", "image/webp"),
                "items/currency/" to setOf("image/png", "image/webp"),
                "items/reward/" to setOf("image/png", "image/webp"),
                "ui/raid-grade/" to setOf("image/png"),
                "bosses/skill-icon/" to setOf("image/png"),
                "user/card-pictures/" to setOf("image/webp", "image/jpeg"),
                "coupons/picture/" to setOf("image/webp"),
                "enemies/icon/" to setOf("image/png", "image/webp"),
                "recruitment/pickup/" to setOf("image/png", "image/jpeg", "image/webp"),
            ),
            AssetPrefixes.contentTypes,
        )
        for (kind in StudentArtKind.entries) {
            val key = "${kind.prefix}1-000000000000.webp"
            assertEquals(kind.prefix, AssetPrefixes.prefixOf(key))
            AssetPrefixes.checkContentType(key, "image/webp")
            for (type in listOf("image/png", "image/jpeg", "image/svg+xml", "text/html")) {
                assertThrows<AssetStoreException>("$key $type") { AssetPrefixes.checkContentType(key, type) }
            }
        }
        for (prefix in AssetPrefixes.contentTypes.keys) assertTrue(AssetKeys.isValidPrefix(prefix), prefix)
        assertEquals(AssetPrefixes.STUDENT_ICON, AssetPrefixes.prefixOf("students/icon/1-000000000000.webp"))
        assertEquals(null, AssetPrefixes.prefixOf("errors/not-found.txt"))
        AssetPrefixes.checkContentType("students/icon/1-000000000000.webp", "image/webp")
    }
}
