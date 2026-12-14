package mollu.archive.account

import java.text.Normalizer
import java.util.Locale

/**
 * The rules of the 명함's typed fields (spec 6.2). `PATCH /me` goes through these; the screen
 * checks the same, but this decides. An empty value clears the field and is handled before these.
 */
object Namecard {
    /** The widths of `users.friend_code`, `users.member_code` and `users.namecard_line` (V35). */
    const val FRIEND_CODE_LENGTH = 12
    const val MEMBER_CODE_LENGTH = 16
    const val LINE_LENGTH = 40

    /**
     * The game's formats (spec 6.2). Only new saves are checked: a code stored under the earlier
     * ranges (V35's checks, which these stay inside) is kept as it is.
     */
    private val FRIEND_CODE = Regex("^[A-Z]{8}$")
    private val MEMBER_CODE = Regex("^[A-Z0-9]{13}$")

    fun friendCode(raw: String): String? = code(raw).takeIf(FRIEND_CODE::matches)

    fun memberCode(raw: String): String? = code(raw).takeIf(MEMBER_CODE::matches)

    /** A code as typed: white space dropped everywhere, upper case. The pattern decides the rest. */
    private fun code(raw: String): String = raw.filterNot { it.isWhitespace() }.uppercase(Locale.ROOT)

    /**
     * The member's own 대표 대사, or null when it breaks the rule: white space at both ends dropped,
     * NFC, 1 to [LINE_LENGTH] code points, the display name's character rules (one line, no
     * invisible character).
     */
    fun line(raw: String): String? {
        val line = Normalizer.normalize(raw.trim(), Normalizer.Form.NFC)
        val codePoints = line.codePoints().toArray()
        return line.takeIf { codePoints.size in 1..LINE_LENGTH && DisplayName.isShowable(codePoints) }
    }
}
