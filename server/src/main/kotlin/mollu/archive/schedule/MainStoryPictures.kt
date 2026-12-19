package mollu.archive.schedule

import mollu.archive.assets.RaidPictureKind
import mollu.archive.jooq.tables.references.RAID_PICTURES
import org.jooq.DSLContext

/** The main story volume pictures a `main_story` entry's `pictureKey` may name (spec 8, 11.1 v1.219). */
object MainStoryPictures {
    /** The uploaded and not taken down ones: `stories/main-volume/<slug>` to the stored file's key. */
    fun uploaded(dsl: DSLContext): Map<String, String> {
        val kind = RaidPictureKind.MAIN_VOLUME
        return dsl
            .select(RAID_PICTURES.NAME, RAID_PICTURES.STORAGE_KEY)
            .from(RAID_PICTURES)
            .where(RAID_PICTURES.KIND.eq(kind.value))
            .and(RAID_PICTURES.TAKEN_DOWN.isFalse)
            .and(RAID_PICTURES.STORAGE_KEY.isNotNull)
            .orderBy(RAID_PICTURES.NAME)
            .fetch()
            .associate { kind.prefix + it.value1()!! to it.value2()!! }
    }
}
