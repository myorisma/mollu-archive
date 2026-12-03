package mollu.archive.tactic

/**
 * The text rules of spec 6.5-8 (plan step 6, section 4 "금지 글자").
 *
 * - No text anywhere holds U+0000 (jsonb and text refuse it) or an unpaired surrogate (it cannot
 *   become UTF-8). For a draft that is all there is, keys included.
 * - A one-line field (title, party name, label, variant, score, clear time) refuses every control
 *   character (Cc). A multi-line field (description, memo) takes line feeds and tabs.
 * - Lengths count code points, as the display name does: "치명타👍" is 4.
 */
object TacticText {
    /** U+0000 or an unpaired surrogate. */
    fun hasForbidden(text: String): Boolean {
        var i = 0
        while (i < text.length) {
            val c = text[i]
            when {
                c == '\u0000' -> {
                    return true
                }

                Character.isHighSurrogate(c) -> {
                    if (i + 1 >= text.length || !Character.isLowSurrogate(text[i + 1])) return true
                    i++
                }

                Character.isLowSurrogate(c) -> {
                    return true
                }
            }
            i++
        }
        return false
    }

    /** True when [text] may stand in a field: nothing forbidden, and only the allowed controls. */
    fun isAllowed(
        text: String,
        multiline: Boolean,
    ): Boolean =
        !hasForbidden(text) &&
            text.none { c ->
                Character.getType(c) == Character.CONTROL.toInt() && !(multiline && (c == '\n' || c == '\t'))
            }

    fun length(text: String): Int = text.codePointCount(0, text.length)
}
