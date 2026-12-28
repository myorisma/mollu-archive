package mollu.archive.officialpicture

import java.net.URI
import java.net.URISyntaxException

/**
 * Where an official picture may come from (official picture fetch plan, section 4): each official site
 * by the form of its page addresses and the one image host, path and query keys its pictures are
 * served from. Exact host names, no wildcard, nothing the admin can add on the screen. Edit [SITES]
 * when a site moves (the Japan site's publisher changes in January 2027).
 *
 * The image hosts of X and YouTube serve everyone's files, and the Korean board's host also holds
 * members' comment pictures, so the page address is required and must be an official post, notice or
 * video; the admin checks that the picture is in the post itself.
 */
object OfficialPictureSources {
    /** The official X accounts, as the home's 공식 링크 name them (web/src/pages/HomeMonth.tsx; a test keeps the two equal). */
    val X_HANDLES: Set<String> = setOf("KR_BlueArchive", "Blue_ArchiveJP")

    private val DIGITS = Regex("[0-9]{1,20}")
    private val VIDEO_ID = Regex("[A-Za-z0-9_-]{11}")

    /** One official site: its page addresses and where its pictures are served from. */
    class Site(
        val name: String,
        val imageHost: String,
        /** The picture's path; [page] is the page's video ID where the path must name it, else null. */
        val imagePath: (path: String, page: String?) -> Boolean,
        /** The query keys a picture address may carry, none by default. */
        val imageQueryKeys: Set<String> = emptySet(),
        /** The page's own key (a YouTube video ID, else ""), or null when [uri] is not a page of this site. */
        val page: (uri: URI) -> String?,
    )

    val SITES: List<Site> =
        listOf(
            Site(
                "Korean board",
                "dszw1qtcnsa5e.cloudfront.net",
                { path, _ -> path.length > 1 },
                // shortcut: any board number of the game's forum passes; neither the plan nor the code holds the
                // list of official boards, so the admin's check covers a thread of another board.
                page = { uri ->
                    val query = queryOf(uri)
                    "".takeIf {
                        uri.host == "forum.nexon.com" && uri.rawPath == "/bluearchive/board_view" &&
                            query != null && query.keys == setOf("board", "thread") &&
                            query.values.all { DIGITS.matches(it) }
                    }
                },
            ),
            Site(
                "Japan news",
                "webusstatic.yo-star.com",
                { path, _ -> under(path, "/bluearchive_jp_web/mainsite/upload/news/") },
                page = { uri ->
                    "".takeIf {
                        uri.host == "bluearchive.jp" && uri.rawQuery == null &&
                            uri.rawPath.removePrefix("/news/newsJump/").let { it != uri.rawPath && DIGITS.matches(it) }
                    }
                },
            ),
            Site(
                "X",
                "pbs.twimg.com",
                { path, _ -> under(path, "/media/") && path.indexOf('/', "/media/".length) < 0 },
                setOf("format", "name"),
                page = { uri ->
                    val parts = uri.rawPath.split('/')
                    "".takeIf {
                        uri.host == "x.com" && uri.rawQuery == null && parts.size == 4 && parts[0] == "" &&
                            parts[1] in X_HANDLES && parts[2] == "status" && DIGITS.matches(parts[3])
                    }
                },
            ),
            // shortcut: a YouTube page address does not show its channel, so "a video of the official
            // account" is the admin's check; the code only ties the picture to the page's video ID.
            Site(
                "YouTube",
                "i.ytimg.com",
                { path, video ->
                    val parts = path.split('/')
                    parts.size == 4 && parts[1] == "vi" && parts[2] == video && parts[3].isNotEmpty()
                },
                page = { uri -> youtubeVideo(uri) },
            ),
        )

    /** Why [pictureUrl] and [pageUrl] cannot be fetched, or null when they can. Sends nothing. */
    fun problem(
        pictureUrl: String,
        pageUrl: String,
    ): OfficialPictureReason? {
        val page = parse(pageUrl) ?: return OfficialPictureReason.PAGE_NOT_OFFICIAL
        val (site, key) =
            SITES.firstNotNullOfOrNull { site -> site.page(page)?.let { site to it } }
                ?: return OfficialPictureReason.PAGE_NOT_OFFICIAL
        val picture = parse(pictureUrl) ?: return OfficialPictureReason.PICTURE_NOT_ALLOWED
        if (picture.host != site.imageHost) return OfficialPictureReason.PICTURE_NOT_ALLOWED
        val query = queryOf(picture) ?: return OfficialPictureReason.PICTURE_NOT_ALLOWED
        if (!site.imageQueryKeys.containsAll(query.keys)) return OfficialPictureReason.PICTURE_NOT_ALLOWED
        if (!site.imagePath(picture.rawPath, key.ifEmpty { null })) return OfficialPictureReason.PICTURE_NOT_ALLOWED
        return null
    }

    /**
     * [address] as an https address on port 443 with a host, no user name or password, no fragment and
     * no `.`/`..` path segment, printable ASCII only (a letter outside it would be sent as `?`), and no
     * encoded dot, slash, backslash or percent sign (`%2e`, `%2f`, `%5c`, `%25` in any case), which a host
     * may decode, once or twice, into a path the checks never saw; null for anything else.
     */
    fun parse(address: String): URI? {
        if (address.length > MAX_LENGTH || address.any { it.code !in PRINTABLE }) return null
        if (ENCODED_PATH_PARTS.containsMatchIn(address)) return null
        val uri =
            try {
                URI(address)
            } catch (e: URISyntaxException) {
                return null
            }
        val ok =
            uri.scheme == "https" && uri.host != null && uri.rawUserInfo == null && uri.rawFragment == null &&
                (uri.port == -1 || uri.port == HTTPS_PORT) && uri.rawPath != null && uri.rawPath.startsWith("/") &&
                uri.normalize().rawPath == uri.rawPath && uri.host == uri.host.lowercase()
        return uri.takeIf { ok }
    }

    /** The query's keys and values; empty for none; null for a key given twice or without `=`. */
    private fun queryOf(uri: URI): Map<String, String>? {
        val raw = uri.rawQuery ?: return emptyMap()
        val pairs = raw.split('&').map { it.split('=', limit = 2) }
        if (pairs.any { it.size != 2 || it[0].isEmpty() }) return null
        val map = pairs.associate { it[0] to it[1] }
        return map.takeIf { it.size == pairs.size }
    }

    /** A file under [prefix], not the prefix itself. */
    private fun under(
        path: String,
        prefix: String,
    ) = path.startsWith(prefix) && path.length > prefix.length

    private fun youtubeVideo(uri: URI): String? {
        val query = queryOf(uri) ?: return null
        val path = uri.rawPath
        val video =
            when (uri.host) {
                "www.youtube.com", "youtube.com" -> {
                    when {
                        path == "/watch" -> query["v"]
                        path.startsWith("/shorts/") -> path.removePrefix("/shorts/")
                        else -> null
                    }
                }

                "youtu.be" -> {
                    path.removePrefix("/")
                }

                else -> {
                    null
                }
            }
        val allowedKeys = if (path == "/watch") setOf("v", "t") else setOf("t")
        return video?.takeIf { VIDEO_ID.matches(it) && allowedKeys.containsAll(query.keys) }
    }

    private const val HTTPS_PORT = 443

    /** `official_picture_requests.picture_url` and `page_url` are varchar(500). */
    const val MAX_LENGTH = 500
    private val PRINTABLE = 0x21..0x7e

    // An encoded percent sign too: %252e is a dot to a host that decodes twice.
    private val ENCODED_PATH_PARTS = Regex("%(2e|2f|5c|25)", RegexOption.IGNORE_CASE)
}
