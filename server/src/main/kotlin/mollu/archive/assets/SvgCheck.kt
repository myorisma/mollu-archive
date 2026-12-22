package mollu.archive.assets

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction

/**
 * A second, incomplete net for an uploaded SVG (only the X logo of the home's 공식 링크, spec 11.1).
 * The guard is the SHA-256 pin: the upload stores only the bytes pinned in the code, checked before
 * the store is written, and the fill checks the pin again. This substring check only catches a
 * plain script, event attribute, `javascript:` address, `foreignObject` or entity declaration; it
 * is easy to get past (a prefixed `<svg:script>`, character references, `<iframe>`, stylesheets)
 * and is not a sanitizer. The page shows the file only through `<img>`, and the CDN sends a CSP that
 * runs nothing.
 */
object SvgCheck {
    private val EVENT_ATTRIBUTE = Regex("""\son[a-z]+\s*=""")

    /** Null when [bytes] are UTF-8 SVG text with none of the above, else why not. */
    fun problem(bytes: ByteArray): String? {
        val text =
            try {
                Charsets.UTF_8
                    .newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes))
                    .toString()
                    .lowercase()
            } catch (_: CharacterCodingException) {
                return "is not SVG text (not UTF-8)"
            }
        return when {
            "<svg" !in text -> "is not an SVG file"
            "<script" in text -> "holds a script"
            EVENT_ATTRIBUTE.containsMatchIn(text) -> "holds an event attribute (on…=)"
            "javascript:" in text -> "holds a javascript: address"
            "<foreignobject" in text -> "holds a foreignObject"
            "<!entity" in text -> "holds an entity declaration"
            else -> null
        }
    }
}
