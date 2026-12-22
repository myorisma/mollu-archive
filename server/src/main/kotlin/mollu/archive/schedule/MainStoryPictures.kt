package mollu.archive.schedule

import mollu.archive.assets.StoryPictureKind
import mollu.archive.jooq.tables.references.STORY_PICTURES
import org.jooq.DSLContext

/**
 * The pictures a `main_story` entry's `pictureKey` may name (spec 8, 11.1 "Main story chapter key
 * art"): the chapter key art, `stories/main-chapter/<name>`. An older volume key
 * (`stories/main-volume/<slug>`) still reads, but names no picture here.
 */
object MainStoryPictures {
    /** The uploaded and not taken down ones: `stories/main-chapter/<name>` to the stored file's key. */
    fun uploaded(dsl: DSLContext): Map<String, String> {
        val kind = StoryPictureKind.MAIN_CHAPTER
        return dsl
            .select(STORY_PICTURES.NAME, STORY_PICTURES.STORAGE_KEY)
            .from(STORY_PICTURES)
            .where(STORY_PICTURES.KIND.eq(kind.value))
            .and(STORY_PICTURES.TAKEN_DOWN.isFalse)
            .and(STORY_PICTURES.STORAGE_KEY.isNotNull)
            .orderBy(STORY_PICTURES.NAME)
            .fetch()
            .associate { kind.prefix + it.value1()!! to it.value2()!! }
    }
}
