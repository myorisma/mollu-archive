package mollu.archive.assets

/**
 * A kind of student picture copied from SchaleDB (plan step 4b, section 4.1). [value] is the
 * kind's name in the source path (`images/student/{value}/{id}.webp`), in settings and in log
 * lines; [prefix] is the kind's part of the asset store, where its takedown scope and write
 * permission are. Which database columns and which source address a kind has is the copy's
 * business (`mollu.archive.basedata.images`).
 */
enum class StudentArtKind(
    val value: String,
    val prefix: String,
) {
    /** The face icon (step 4). */
    ICON("icon", AssetPrefixes.STUDENT_ICON),

    /** The upper-body picture: sent as the 미래시 pickup student's `collectionUrl` (spec 8). */
    COLLECTION("collection", AssetPrefixes.STUDENT_COLLECTION),

    /** The full-body picture: sent as GET /students/{id}'s `portraitUrl` (spec 8). */
    PORTRAIT("portrait", AssetPrefixes.STUDENT_PORTRAIT),
}
