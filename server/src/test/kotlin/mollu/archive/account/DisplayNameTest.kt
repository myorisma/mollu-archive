package mollu.archive.account

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * The display name rule (plan step 5, section 9, test 1; spec 6.2). No database.
 *
 * Every character that is not plain visible text is written as its code point ([cp]), so the
 * source shows what is tested and no editor or tool can drop or change it.
 */
class DisplayNameTest {
    /** The text of these code points. */
    private fun cp(vararg codePoints: Int): String = String(codePoints, 0, codePoints.size)

    private val grinning = cp(0x1F600)
    private val koreanFlag = cp(0x1F1F0, 0x1F1F7)
    private val thumbsUpMediumSkin = cp(0x1F44D, 0x1F3FD)
    private val redHeart = cp(0x2764, 0xFE0F)
    private val womanTechnologist = cp(0x1F469, 0x200D, 0x1F4BB)

    private fun assertRejected(
        name: String?,
        why: String,
    ) = assertNull(
        DisplayName.parse(name),
        "$why: ${name?.codePoints()?.toArray()?.joinToString { "U+%04X".format(it) }}",
    )

    @Test
    fun `white space at both ends is dropped, inside it stays`() {
        assertEquals("선생님", DisplayName.parse("  선생님\t "))
        // No-break and ideographic spaces count as white space too.
        assertEquals("선생님", DisplayName.parse(cp(0xA0) + "선생님" + cp(0x3000)))
        assertEquals("몰루 선생", DisplayName.parse(" 몰루 선생 "))
    }

    @Test
    fun `the name is stored in NFC`() {
        // A Hangul syllable written as its two jamo, and e with a combining acute accent.
        val decomposedGa = cp(0x1100, 0x1161)
        assertEquals("가", DisplayName.parse(decomposedGa))
        assertEquals(cp(0xE9), DisplayName.parse("e" + cp(0x301)))
        // 16 decomposed syllables are 32 code points before NFC and 16 after.
        assertEquals("가".repeat(16), DisplayName.parse(decomposedGa.repeat(16)))
    }

    @Test
    fun `1 to 16 characters, counted as code points`() {
        assertEquals("가", DisplayName.parse("가"))
        assertEquals("가".repeat(16), DisplayName.parse("가".repeat(16)))
        assertRejected("가".repeat(17), "17 characters")

        // One code point (two UTF-16 units): 1 character.
        assertEquals(grinning.repeat(16), DisplayName.parse(grinning.repeat(16)))
        assertRejected(grinning.repeat(17), "17 emoji")
        // A flag is two regional indicators: 2 characters.
        assertEquals(koreanFlag.repeat(8), DisplayName.parse(koreanFlag.repeat(8)))
        assertRejected(koreanFlag.repeat(8) + "a", "17 code points")
    }

    @Test
    fun `a name of emoji alone is allowed, with what joins a flag, a skin tone or a variation`() {
        // Regional indicators (So), a skin tone (Sk), the variation selector U+FE0F (Mn).
        for (name in listOf(grinning, koreanFlag, thumbsUpMediumSkin, redHeart, cp(0x2605), "!")) {
            assertEquals(name, DisplayName.parse(name))
        }
    }

    @Test
    fun `control characters and line and paragraph separators are refused`() {
        for (c in listOf(0x00, 0x09, 0x0A, 0x7F, 0x85, 0x2028, 0x2029)) {
            assertRejected("이름" + cp(c) + "이름", "control or separator")
        }
    }

    @Test
    fun `every format character is refused`() {
        val format =
            listOf(
                0x200E, // left-to-right mark
                0x200F, // right-to-left mark
                0x061C, // Arabic letter mark
                0x202A, // left-to-right embedding
                0x202E, // right-to-left override
                0x2066, // left-to-right isolate
                0x2069, // pop directional isolate
                0x200B, // zero width space
                0x200C, // zero width non-joiner
                0x200D, // zero width joiner
                0x2060, // word joiner
                0xFEFF, // zero width no-break space (byte order mark)
                0xE0041, // tag latin capital letter A
            )
        for (c in format) {
            assertRejected("이름" + cp(c) + "이름", "format character")
            assertRejected(cp(c), "format character alone")
        }
        // The joiner holds emoji sequences together, so these are refused (decision 3).
        assertRejected(womanTechnologist, "emoji joined with ZWJ")
        assertRejected("관리자" + cp(0x200B), "a reserved name with a zero width space")
    }

    @Test
    fun `letters that show nothing are refused`() {
        // The Hangul fillers (Lo) and the blank Braille pattern (So).
        for (c in listOf(0x3164, 0x115F, 0x1160, 0xFFA0, 0x2800)) {
            assertRejected(cp(c), "blank-looking letter alone")
            assertRejected(cp(c, c, c), "blank-looking letters")
            assertRejected("이" + cp(c) + "름", "blank-looking letter inside")
        }
    }

    @Test
    fun `a name needs a visible character`() {
        assertRejected(null, "no name")
        assertRejected("", "empty")
        assertRejected("   ", "spaces only")
        assertRejected(cp(0x3000), "ideographic space only")
        // Combining marks alone (Mn) show nothing by themselves.
        assertRejected(cp(0x301, 0x301), "marks only")
        // A lone half of a surrogate pair is not text.
        assertRejected("이름" + Char(0xD800), "lone surrogate")
    }

    @Test
    fun `reserved names are refused, without regard to white space and case`() {
        val fullWidthAdmin = cp(0xFF41, 0xFF44, 0xFF4D, 0xFF49, 0xFF4E)
        for (name in listOf(
            "관리자",
            " 관 리 자 ",
            "운영자",
            "admin",
            "ADMIN",
            "Admin",
            fullWidthAdmin,
            "Mollu Archive",
            "몰루 아카이브",
        )) {
            assertRejected(name, "reserved")
        }
        // Only the same name: a name that contains one is someone's nickname.
        assertEquals("관리자의 친구", DisplayName.parse("관리자의 친구"))
        assertEquals("admin2", DisplayName.parse("admin2"))
    }

    @Test
    fun `members may share a name, and the screen's suffix is not added`() {
        assertEquals("선생님", DisplayName.parse("선생님"))
        assertEquals("몰루", DisplayName.parse("몰루"))
    }
}
