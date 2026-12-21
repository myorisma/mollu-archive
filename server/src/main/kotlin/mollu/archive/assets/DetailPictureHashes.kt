package mollu.archive.assets

/**
 * The student detail's pictures the code knows (Step 12 plan A8, `detail_pictures`): the full SHA-256
 * of each file, by kind and code ([DetailPictureKind] says the shape of each kind's code). The upload
 * and the fill refuse any other bytes, so adding or changing a picture is a code change. A code without
 * an entry draws the screen's fallback (plan A6a). The pictures themselves are never in the repository.
 *
 * **Not pinned yet: every table is empty**, so `mollu detail-pictures <kind>` refuses to upload until
 * its kind's lines are added. A line is `"<code>" to "<SHA-256 of <code>.png, lower case>",`, one per
 * file of the upload folder, sorted by code; the person who holds the files makes them in that folder
 * (PowerShell):
 *
 * ```
 * Get-ChildItem *.png | Sort-Object Name | ForEach-Object {
 *   '            "{0}" to "{1}",' -f $_.BaseName, (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower() }
 * ```
 */
object DetailPictureHashes {
    /** School emblems by `School` code. */
    val SCHOOL: Map<String, String> = emptyMap()

    /** Weapon pictures by `WeaponImg`. */
    val WEAPON: Map<String, String> = emptyMap()

    /** Skill icons by the skill's `Icon`. */
    val SKILL: Map<String, String> = emptyMap()

    /** Equipment icons by `<Category>_T<tier>`. */
    val EQUIPMENT: Map<String, String> = emptyMap()

    /** 애용품 pictures by the student ID. */
    val GEAR: Map<String, String> = emptyMap()

    /** Gift icons by item ID. */
    val GIFT: Map<String, String> = emptyMap()
}
