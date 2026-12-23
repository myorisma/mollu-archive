package mollu.archive.assets

/**
 * The story pictures the code knows (spec 11.1 "Main story chapter key art"): by name, the full
 * SHA-256 of the file a person uploads (the notice's picture stripped of its metadata) and the address
 * of the official notice it came from. The upload and the fill refuse any other picture, so adding or
 * changing one is a code change. The pictures themselves are never in the repository.
 */
object StoryPictureHashes {
    /**
     * The home's main story chapter key art. Each file is fetched only after the user's OK (spec 11.1);
     * an entry without one shows its fallback plate.
     */
    val MAIN_CHAPTER: Map<String, StoryPicturePin> =
        mapOf(
            "kr-p2-vol2-odysseia-c1-second" to
                StoryPicturePin(
                    sha256 = "ab824eb06f332099d2f7165b8e22711063fbc3f9649526f97616f35a5f7dceff",
                    noticeUrl = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3598952",
                ),
            "jp-p2-ex-lore-c3" to
                StoryPicturePin(
                    sha256 = "418ce084ab29616e5d92d553b9788e308b1bdaf5c9c1c7768162e68b9918af53",
                    noticeUrl = "https://bluearchive.jp/news/newsJump/701",
                ),
        )
}

/** One story picture pin: the uploaded file's SHA-256 and the notice address it came from. */
data class StoryPicturePin(
    val sha256: String,
    val noticeUrl: String,
)
