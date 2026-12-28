package mollu.archive.officialpicture

import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.StoryPicture

/** The kinds an official picture request may be for (plan section 3), with the prefix each goes under. */
enum class OfficialPictureKind(
    val value: String,
    val prefix: String,
) {
    /** The coupon draft's `pictureKey`; no target. */
    COUPON("coupon", AssetPrefixes.COUPON_PICTURE),

    /** `event_pictures` kind `key_art`; the target is the SchaleDB event ID. */
    KEY_ART("key_art", AssetPrefixes.EVENT_KEY_ART),

    /** `story_pictures` kind `main_chapter`; the target is the story picture name. */
    MAIN_CHAPTER("main_chapter", AssetPrefixes.STORY_MAIN_CHAPTER),
    ;

    /** Whether [target] is one this kind may have: none, an event number, or a chapter picture name. */
    fun takes(target: String?): Boolean =
        when (this) {
            COUPON -> {
                target == null
            }

            KEY_ART -> {
                target != null && EVENT_ID.matches(target)
            }

            MAIN_CHAPTER -> {
                target != null && target.length <= StoryPicture.MAX_NAME &&
                    StoryPicture.NAME.matches(target)
            }
        }

    companion object {
        fun of(value: String): OfficialPictureKind? = entries.firstOrNull { it.value == value }

        private val EVENT_ID = Regex("^[1-9][0-9]{0,3}$")
    }
}

/** A request's state (`official_picture_requests.state`). */
enum class OfficialPictureState(
    val value: String,
) {
    WAITING("waiting"),

    /** Taken by a fetch run, recorded before the host is asked; a run killed halfway leaves it so. */
    FETCHING("fetching"),
    FETCHED("fetched"),
    DONE("done"),
    FAILED("failed"),
}

/**
 * Why a request failed: a fixed list the admin screen words in our own text, never the raw error
 * (plan section 3, step 5). [value] is `official_picture_requests.reason` and the API's code.
 */
enum class OfficialPictureReason(
    val value: String,
) {
    /** The page address is not an official notice, post or video (section 4). */
    PAGE_NOT_OFFICIAL("pageNotOfficial"),

    /** The picture address is not on the page site's image host and path, or carries other query keys. */
    PICTURE_NOT_ALLOWED("pictureNotAllowed"),

    /** The host name has no address. */
    NAME_NOT_FOUND("nameNotFound"),

    /** Some address of the host name is a private, loopback, link-local, multicast or reserved one. */
    PRIVATE_ADDRESS("privateAddress"),

    /** The host could not be reached, or the connection broke. */
    CONNECTION_FAILED("connectionFailed"),

    /** No answer in time (connect, read, or the whole request). */
    TIMEOUT("timeout"),

    /** The host answered with a redirect, which is never followed. */
    REDIRECT("redirect"),

    /** 403: the host refused; the host is stopped until a person clears it. */
    REFUSED("refused"),

    /** 429: too many requests; the host is stopped until a person clears it. */
    RATE_LIMITED("rateLimited"),

    /** Any other status than 200, or an answer that is not HTTP. */
    BAD_ANSWER("badAnswer"),

    /** The answer's type is not PNG or JPEG. */
    WRONG_TYPE("wrongType"),

    /** The bytes do not start as the type says. */
    WRONG_SIGNATURE("wrongSignature"),

    /** Over 16 MB. */
    TOO_LARGE("tooLarge"),

    /** The header states more pixels than the fetch step converts (6 million, plan section 4). */
    TOO_MANY_PIXELS("tooManyPixels"),

    /** The picture cannot be read. */
    UNREADABLE("unreadable"),

    /** Still over 1 MB as a WebP; the quality is not lowered by itself (plan section 5). */
    TOO_LARGE_CONVERTED("tooLargeConverted"),

    /** The prefix or the target is taken down. */
    TAKEN_DOWN("takenDown"),

    /** The fetch run that took it ended halfway (killed, out of memory, a restart); not asked again by itself. */
    INTERRUPTED("interrupted"),

    /** The fetch step could not write the picture folder. */
    FOLDER_FAILED("folderFailed"),

    /** A file in the picture folder is missing or is not what the fetch step wrote. */
    FILE_CHANGED("fileChanged"),

    /** The row's target is not one its kind may have (a row not written by the admin screen). */
    INVALID_TARGET("invalidTarget"),
}
