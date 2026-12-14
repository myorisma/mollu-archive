package mollu.archive.account

import java.text.Normalizer
import java.util.Locale

/**
 * The display name rule (spec 6.2; plan step 5, section 6; decision 3). Sign-up and `PATCH /me`
 * both go through [parse]. The screen checks the length as well, but this decides.
 *
 * The name is a nickname the member picks. The screen shows it as `{name} 선생님`; that suffix is
 * never stored and never in the API.
 */
object DisplayName {
    /**
     * In code points, the way PostgreSQL counts a `varchar`. The column is wider ([COLUMN_LENGTH]):
     * a name stored under the earlier limit of 30 stays as it is until its member renames.
     */
    const val MAX_LENGTH = 16

    /** The width of `users.display_name` (V4). */
    const val COLUMN_LENGTH = 30

    /**
     * Names nobody may take, compared without white space and case (see [comparable]). Members
     * may share a name, so without this anyone could appear as the admin.
     */
    private val RESERVED =
        setOf(
            "관리자",
            "운영자",
            "운영진",
            "운영팀",
            "몰루아카이브",
            "admin",
            "administrator",
            "moderator",
            "operator",
            "molluarchive",
            "mollu-archive",
        )

    /**
     * Letters that show nothing although their category is a letter or a symbol: the Hangul fillers
     * (Lo) and the blank Braille pattern (So).
     */
    private val BLANK_LOOKING = setOf(0x3164, 0x115F, 0x1160, 0xFFA0, 0x2800)

    private val INVISIBLE_CATEGORIES =
        setOf(
            Character.CONTROL,
            // Every format character: direction marks and isolates, zero width space, joiner and
            // non-joiner, word joiner, BOM and the tag characters. The joiner (ZWJ) holds emoji
            // sequences together, so those are refused as well (decision 3).
            Character.FORMAT,
            Character.LINE_SEPARATOR,
            Character.PARAGRAPH_SEPARATOR,
            // A lone half of a surrogate pair: not text at all.
            Character.SURROGATE,
        ).map { it.toInt() }.toSet()

    /** L, N, P and S: a name needs at least one of these. A single emoji (So) is enough. */
    private val VISIBLE_CATEGORIES =
        setOf(
            Character.UPPERCASE_LETTER,
            Character.LOWERCASE_LETTER,
            Character.TITLECASE_LETTER,
            Character.MODIFIER_LETTER,
            Character.OTHER_LETTER,
            Character.DECIMAL_DIGIT_NUMBER,
            Character.LETTER_NUMBER,
            Character.OTHER_NUMBER,
            Character.CONNECTOR_PUNCTUATION,
            Character.DASH_PUNCTUATION,
            Character.START_PUNCTUATION,
            Character.END_PUNCTUATION,
            Character.INITIAL_QUOTE_PUNCTUATION,
            Character.FINAL_QUOTE_PUNCTUATION,
            Character.OTHER_PUNCTUATION,
            Character.MATH_SYMBOL,
            Character.CURRENCY_SYMBOL,
            Character.MODIFIER_SYMBOL,
            Character.OTHER_SYMBOL,
        ).map { it.toInt() }.toSet()

    /**
     * The name to store, or null when [raw] breaks the rule. White space at both ends is dropped
     * and the rest is put in NFC first, so the stored name is the one that was checked.
     *
     * Length counts code points: an emoji of one code point is 1, a flag or an emoji with a skin
     * tone is 2. What joins those (regional indicators So, skin tones Sk, the variation selector
     * U+FE0F Mn) is allowed.
     */
    fun parse(raw: String?): String? {
        if (raw == null) return null
        val name = Normalizer.normalize(raw.trim(), Normalizer.Form.NFC)
        val codePoints = name.codePoints().toArray()
        return when {
            codePoints.isEmpty() || codePoints.size > MAX_LENGTH -> null
            !isShowable(codePoints) -> null
            comparable(name) in RESERVED -> null
            else -> name
        }
    }

    /**
     * The character rule, also the 명함's own line's (spec 6.2): no invisible or blank-looking
     * character, and at least one that shows.
     */
    fun isShowable(codePoints: IntArray): Boolean =
        codePoints.none { Character.getType(it) in INVISIBLE_CATEGORIES || it in BLANK_LOOKING } &&
            codePoints.any { Character.getType(it) in VISIBLE_CATEGORIES }

    /**
     * The form a name is compared in against [RESERVED]: compatibility forms folded (NFKC, so a
     * full-width "ＡＤＭＩＮ" is "ADMIN"), no white space anywhere, lower case. Only for the
     * comparison; the stored name keeps its own form.
     */
    private fun comparable(name: String): String =
        Normalizer
            .normalize(name, Normalizer.Form.NFKC)
            .filterNot { it.isWhitespace() }
            .lowercase(Locale.ROOT)
}
