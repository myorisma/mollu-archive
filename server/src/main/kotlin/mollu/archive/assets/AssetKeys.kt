package mollu.archive.assets

import java.security.MessageDigest
import java.util.HexFormat

/**
 * The key rules of the asset store (plan step 4, section 3). Every [AssetStore] checks the keys
 * and prefixes it is handed with [checkKey] and [checkPrefix].
 *
 * A key is lowercase letters, digits and `/ _ . -`, starts with a letter or digit, and has no
 * empty segment, no `.` or `..` segment and no `..` anywhere. So a key never leaves the store's
 * folder, and names such as `STOP` or `.tmp/` that the local folder keeps for itself are never
 * keys.
 *
 * **Every asset key carries a hash of its content, and a written key never changes content**
 * (see [AssetStore]): the store and the CDN cache every key for a year as `immutable`.
 */
object AssetKeys {
    private val KEY = Regex("^[a-z0-9][a-z0-9/_.-]*$")

    /** Hex digits of the SHA-256 in a student picture key: 48 bits, plenty within one student. */
    const val STUDENT_ART_HASH_LENGTH = 12

    fun isValidKey(key: String): Boolean =
        KEY.matches(key) &&
            ".." !in key &&
            key.split('/').none { it.isEmpty() || it == "." }

    /** A prefix is `""` (everything) or a valid key followed by `/`, such as `students/icon/`. */
    fun isValidPrefix(prefix: String): Boolean =
        prefix.isEmpty() || (prefix.endsWith('/') && isValidKey(prefix.dropLast(1)))

    fun checkKey(key: String) {
        if (!isValidKey(key)) throw AssetStoreException("invalid asset key \"${quote(key)}\"")
    }

    fun checkPrefix(prefix: String) {
        if (!isValidPrefix(prefix)) throw AssetStoreException("invalid asset key prefix \"${quote(prefix)}\"")
    }

    /**
     * The key of one student picture: `students/{kind}/{id}-{first 12 hex digits of SHA-256}.webp`.
     * The same picture gives the same key, so copying again writes nothing and the address stays.
     */
    fun studentArt(
        kind: StudentArtKind,
        studentId: Int,
        bytes: ByteArray,
    ): String = "${kind.prefix}$studentId-${sha256(bytes).take(STUDENT_ART_HASH_LENGTH)}.webp"

    /** The key of a student's face icon, [studentArt] of [StudentArtKind.ICON]. */
    fun studentIcon(
        studentId: Int,
        bytes: ByteArray,
    ): String = studentArt(StudentArtKind.ICON, studentId, bytes)

    /**
     * Whether [key] is a file of this kind of exactly this student: `1000` does not match
     * `10000-…`, another kind's prefix never matches, and other names under the prefix (such as
     * an S3 `_probe-…` object) never match.
     */
    fun isStudentArtFile(
        kind: StudentArtKind,
        studentId: Int,
        key: String,
    ): Boolean {
        val name = key.removePrefix(kind.prefix)
        if (name.length == key.length) return false
        return STUDENT_ART_NAME.matchEntire(name)?.groupValues?.get(1) == studentId.toString()
    }

    /** [isStudentArtFile] of [StudentArtKind.ICON]. */
    fun isStudentIconFile(
        studentId: Int,
        key: String,
    ): Boolean = isStudentArtFile(StudentArtKind.ICON, studentId, key)

    private val STUDENT_ART_NAME = Regex("^([0-9]+)-[0-9a-f]{$STUDENT_ART_HASH_LENGTH}\\.webp$")

    /**
     * The key of one of the UI pictures (step 11d): `{prefix}{code}-{first 12 hex digits of
     * SHA-256}.png`, such as `ui/terrain/street-1a2b3c4d5e6f.png`. Like [studentArt], the same
     * picture gives the same key. The 준비 중 clip ends in [extension] `mp4` instead.
     */
    fun uiIcon(
        prefix: String,
        code: String,
        bytes: ByteArray,
        extension: String = "png",
    ): String = "$prefix$code-${sha256(bytes).take(STUDENT_ART_HASH_LENGTH)}.$extension"

    /**
     * Whether [key] is a picture of exactly [code] under [prefix] that ends in [extension]: `street`
     * does not match `streets-…`, a probe object (`_probe-…`) never matches, and an `.mp4` is not a
     * sprite nor a `.png` the 준비 중 clip.
     */
    fun isUiIconFile(
        prefix: String,
        code: String,
        key: String,
        extension: String = "png",
    ): Boolean {
        val name = key.removePrefix(prefix)
        if (name.length == key.length) return false
        val parts = UI_ICON_NAME.matchEntire(name)?.groupValues ?: return false
        return parts[1] == code && parts[3] == extension
    }

    /** Whether the name of [key] carries the hash of [bytes], as [uiIcon] makes it. */
    fun matchesContent(
        key: String,
        bytes: ByteArray,
    ): Boolean {
        val hash = UI_ICON_NAME.matchEntire(key.substringAfterLast('/'))?.groupValues?.get(2) ?: return false
        return hash == sha256(bytes).take(STUDENT_ART_HASH_LENGTH)
    }

    /**
     * The key of a boss banner (step 11e, banner WebP plan): `bosses/banner/{boss key}-{first 12 hex
     * digits of SHA-256}.webp`, made like [uiIcon]. [isUiIconFile] and [matchesContent] read it as well.
     */
    fun bossBanner(
        bossKey: String,
        bytes: ByteArray,
    ): String = uiIcon(AssetPrefixes.BOSS_BANNER, bossKey, bytes, "webp")

    /**
     * Whether [key] is a banner of exactly [bossKey]: `goz` does not match `gozz-…`. Only the WebP: the
     * old `.png` beside it is not looked at.
     */
    fun isBossBannerFile(
        bossKey: String,
        key: String,
    ): Boolean = isUiIconFile(AssetPrefixes.BOSS_BANNER, bossKey, key, "webp")

    // The code is a UI code (`street`) or a boss key (`drumbarka`): lowercase letters, digits, `_`
    // and `-`. The hash is always the last `-` part, so a code with `-` still reads back whole.
    private val UI_ICON_NAME = Regex("^([a-z0-9_-]+)-([0-9a-f]{$STUDENT_ART_HASH_LENGTH})\\.(png|mp4|webp|jpg|svg)$")

    /** The SHA-256 of [bytes] as 64 lowercase hex digits. */
    internal fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun quote(text: String): String = text.take(MAX_QUOTED)

    private const val MAX_QUOTED = 200
}
