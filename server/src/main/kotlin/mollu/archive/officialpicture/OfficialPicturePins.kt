package mollu.archive.officialpicture

import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_REQUESTS
import org.jooq.DSLContext

/** A done official picture request as a fill reads it: the stored key, the source's SHA-256 and the page. */
data class OfficialPicturePin(
    val key: String,
    val sha256: String,
    val pageUrl: String,
)

/**
 * The pins the fills of key art and chapter art read from the database (plan section 5): the newest done
 * request per target, which wins over a pin in the code, so a new picture replaces the row's.
 */
object OfficialPicturePins {
    fun of(
        dsl: DSLContext,
        kind: OfficialPictureKind,
    ): Map<String, OfficialPicturePin> {
        val t = OFFICIAL_PICTURE_REQUESTS
        return dsl
            .selectFrom(t)
            .where(t.KIND.eq(kind.value))
            .and(t.STATE.eq(OfficialPictureState.DONE.value))
            .orderBy(t.ID)
            .fetch()
            .associate { it.target!! to OfficialPicturePin(it.storageKey!!, it.sha256!!, it.pageUrl!!) }
    }
}
