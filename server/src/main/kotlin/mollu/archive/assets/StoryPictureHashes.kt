package mollu.archive.assets

/**
 * The story pictures the code knows (spec 11.1 "Main story chapter key art"): by name, the full
 * SHA-256 of the file a person uploads (the notice's picture stripped of its metadata) and the address
 * of the official notice it came from. The upload and the fill refuse any other picture, so adding or
 * changing one is a code change. The pictures themselves are never in the repository.
 */
object StoryPictureHashes {
    /**
     * The home's main story chapter key art. Each file is fetched only after the user's OK (spec 11.1),
     * so none is pinned yet: an entry shows its fallback plate, and `mollu story-pictures main_chapter`
     * fails until pins are added.
     */
    val MAIN_CHAPTER: Map<String, StoryPicturePin> = emptyMap()
}

/** One story picture pin: the uploaded file's SHA-256 and the notice address it came from. */
data class StoryPicturePin(
    val sha256: String,
    val noticeUrl: String,
)
