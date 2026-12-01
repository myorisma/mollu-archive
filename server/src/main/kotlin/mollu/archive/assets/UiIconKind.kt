package mollu.archive.assets

import org.springframework.util.unit.DataSize

/**
 * A kind of the UI pictures (step 11d, spec 6.2 `ui_icons`): [value] is the `kind` column
 * and the API's group, [prefix] the kind's part of the asset store, [codes] the rows it has. All
 * are PNG files of one color, painted by the screen with a CSS mask.
 */
enum class UiIconKind(
    val value: String,
    val prefix: String,
    val codes: List<String>,
) {
    /** The three terrain icons, copied from SchaleDB. */
    TERRAIN("terrain", AssetPrefixes.UI_TERRAIN, listOf("street", "outdoor", "indoor")),

    /** The attack and defense type icons, copied from SchaleDB. */
    TYPE("type", AssetPrefixes.UI_TYPE, listOf("attack", "defense")),

    /** The striker and special lettering (spec 11.1), uploaded from a local folder ([ClassImage]). */
    CLASS("class", AssetPrefixes.UI_CLASS, listOf("striker", "special")),
    ;

    companion object {
        /** The largest UI picture accepted (spec 12: 64 KB; the pictures measured 2 to 5 KB). */
        val MAX_BYTES: DataSize = DataSize.ofKilobytes(64)

        fun of(value: String): UiIconKind? = entries.firstOrNull { it.value == value }
    }
}

/**
 * The two class lettering pictures (spec 11.1): the code and the SHA-256 of each file. The upload
 * ([ClassImageUpload]) reads `<code>.png` from the local folder and checks it against this
 * SHA-256. The pictures themselves are never in the repository.
 */
enum class ClassImage(
    val code: String,
    /** The SHA-256 of the file: the upload and the fill refuse any other bytes. */
    val sha256: String,
) {
    STRIKER("striker", "4bb6618057d4bfcfc29b109046fd985a399b714b1152999554b88597ff483a3a"),
    SPECIAL("special", "555629732851a4b2affb458d2eabe72cf562a16c7c07175c51d1f5f5f3412057"),
}
