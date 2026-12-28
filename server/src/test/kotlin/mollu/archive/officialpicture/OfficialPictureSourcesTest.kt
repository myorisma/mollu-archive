package mollu.archive.officialpicture

import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * The address checks of plan section 4, with made-up notice numbers, post IDs, video IDs and file
 * names on the real host names. Nothing is fetched.
 */
class OfficialPictureSourcesTest {
    private val krPage = "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1234567"
    private val krPicture = "https://dszw1qtcnsa5e.cloudfront.net/community/20261228/abc/made-up.png"
    private val jpPage = "https://bluearchive.jp/news/newsJump/999"
    private val jpPicture = "https://webusstatic.yo-star.com/bluearchive_jp_web/mainsite/upload/news/made-up.jpg"
    private val xPage = "https://x.com/KR_BlueArchive/status/1234567890123456789"
    private val xPicture = "https://pbs.twimg.com/media/MadeUpId123?format=jpg&name=orig"
    private val ytPage = "https://www.youtube.com/watch?v=AbCdEfGhIjK"
    private val ytPicture = "https://i.ytimg.com/vi/AbCdEfGhIjK/hq720.jpg"

    private fun check(
        picture: String,
        page: String,
    ) = OfficialPictureSources.problem(picture, page)

    @Test
    fun `a picture of each official site with its page passes`() {
        assertNull(check(krPicture, krPage))
        assertNull(check(jpPicture, jpPage))
        assertNull(check(xPicture, xPage))
        assertNull(check(xPicture, "https://x.com/Blue_ArchiveJP/status/1"))
        assertNull(check("https://pbs.twimg.com/media/MadeUpId123", xPage))
        assertNull(check(ytPicture, ytPage))
        assertNull(check(ytPicture, "https://youtube.com/watch?v=AbCdEfGhIjK&t=30"))
        assertNull(check(ytPicture, "https://www.youtube.com/shorts/AbCdEfGhIjK"))
        assertNull(check(ytPicture, "https://youtu.be/AbCdEfGhIjK"))
        assertNull(check("https://dszw1qtcnsa5e.cloudfront.net:443/made-up.png", krPage))
    }

    @Test
    fun `a host off the list is refused`() {
        assertEquals(PICTURE, check("https://d2t5jvnhy1royk.cloudfront.net/made-up.png", krPage))
        assertEquals(PICTURE, check("https://example.com/made-up.png", krPage))
        // A listed host, but for another site's page.
        assertEquals(PICTURE, check(xPicture, krPage))
        assertEquals(PICTURE, check(krPicture, ytPage))
    }

    @Test
    fun `http, another port, a user name and a fragment are refused`() {
        assertEquals(PICTURE, check(krPicture.replace("https://", "http://"), krPage))
        assertEquals(PICTURE, check("https://dszw1qtcnsa5e.cloudfront.net:8443/made-up.png", krPage))
        assertEquals(PICTURE, check("https://user:secret@dszw1qtcnsa5e.cloudfront.net/made-up.png", krPage))
        assertEquals(PICTURE, check("$krPicture#top", krPage))
        assertEquals(PICTURE, check("https://dszw1qtcnsa5e.cloudfront.net/a/../made-up.png", krPage))
        assertEquals(PICTURE, check("https://DSZW1QTCNSA5E.cloudfront.net/made-up.png", krPage))
        assertEquals(PAGE, check(krPicture, krPage.replace("https://", "http://")))
    }

    @Test
    fun `an encoded dot, slash, backslash or percent sign in any case is refused`() {
        val news = "https://webusstatic.yo-star.com/bluearchive_jp_web/mainsite/upload/news"
        assertEquals(PICTURE, check("$news/%2e%2e/%2e%2e/%2e%2e/img/logo.png", jpPage))
        assertEquals(PICTURE, check("$news/%2E%2E/%2E%2E/img/logo.png", jpPage))
        assertEquals(PICTURE, check("https://i.ytimg.com/vi/AbCdEfGhIjK/%2e%2e%2fZzZzZzZzZzZ%2fhq720.jpg", ytPage))
        assertEquals(PICTURE, check("https://i.ytimg.com/vi/AbCdEfGhIjK/a%2Fb.jpg", ytPage))
        assertEquals(PICTURE, check("$news/a%5cb.png", jpPage))
        assertEquals(PICTURE, check("$news/a%5Cb.png", jpPage))
        // The QA examples under the allowed prefix, as given.
        assertEquals(PICTURE, check("$news/%2e%2e/%2e%2e/x.png", jpPage))
        assertEquals(PICTURE, check("$news/..%2F..%2Fx.png", jpPage))
        // Encoded twice: a host that decodes twice would see the dots.
        assertEquals(PICTURE, check("$news/%252e%252e/%252e%252e/x.png", jpPage))
        assertEquals(PICTURE, check("$news/a%25b.png", jpPage))
    }

    @Test
    fun `a letter outside printable ASCII is refused`() {
        // URI takes it, and the request line would send it as "?", another address.
        assertEquals(PICTURE, check("https://pbs.twimg.com/media/MadeéUp?format=jpg&name=orig", xPage))
        assertEquals(PICTURE, check("https://dszw1qtcnsa5e.cloudfront.net/가.png", krPage))
        assertEquals(PAGE, check(krPicture, "https://forum.nexon.com/bluearchive/board_view?board=1&thread=2 "))
    }

    @Test
    fun `a wrong path prefix is refused`() {
        assertEquals(PICTURE, check("https://webusstatic.yo-star.com/bluearchive_jp_web/img/logo.png", jpPage))
        assertEquals(PICTURE, check("https://webusstatic.yo-star.com/bluearchive_jp_web/mainsite/upload/news/", jpPage))
        assertEquals(PICTURE, check("https://pbs.twimg.com/profile_images/1/made-up.jpg", xPage))
        assertEquals(PICTURE, check("https://pbs.twimg.com/profile_banners/1/2", xPage))
        assertEquals(PICTURE, check("https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg", xPage))
        assertEquals(PICTURE, check("https://pbs.twimg.com/media/a/b", xPage))
        assertEquals(PICTURE, check("https://i.ytimg.com/vi_webp/AbCdEfGhIjK/hq720.webp", ytPage))
    }

    @Test
    fun `a post of another X account is refused`() {
        assertEquals(PAGE, check(xPicture, "https://x.com/someone_else/status/1"))
        assertEquals(PAGE, check(xPicture, "https://x.com/CAFE_MEMORIAL/status/1"))
    }

    @Test
    fun `a YouTube picture of another video than the page's is refused`() {
        assertEquals(PICTURE, check("https://i.ytimg.com/vi/ZzZzZzZzZzZ/hq720.jpg", ytPage))
        assertEquals(PICTURE, check("https://i.ytimg.com/vi/ZzZzZzZzZzZ/hq720.jpg", "https://youtu.be/AbCdEfGhIjK"))
    }

    @Test
    fun `an extra query key is refused`() {
        assertEquals(PICTURE, check("$xPicture&x=1", xPage))
        assertEquals(PICTURE, check("https://pbs.twimg.com/media/MadeUpId123?format=jpg&format=png", xPage))
        assertEquals(PICTURE, check("$krPicture?w=100", krPage))
        assertEquals(PICTURE, check("$ytPicture?sqp=1", ytPage))
        assertEquals(PAGE, check(ytPicture, "$ytPage&list=PL1"))
        assertEquals(PAGE, check(xPicture, "$xPage?s=20"))
        assertEquals(PAGE, check(krPicture, "$krPage&page=2"))
    }

    @Test
    fun `a page that is not an official notice, post or video is refused`() {
        assertEquals(PAGE, check(krPicture, "https://forum.nexon.com/bluearchive/board_list?board=1076"))
        assertEquals(PAGE, check(krPicture, "https://forum.nexon.com/otherGame/board_view?board=1&thread=2"))
        assertEquals(PAGE, check(jpPicture, "https://bluearchive.jp/news"))
        assertEquals(PAGE, check(jpPicture, "https://bluearchive.jp/news/newsJump/abc"))
        assertEquals(PAGE, check(xPicture, "https://x.com/KR_BlueArchive"))
        assertEquals(PAGE, check(xPicture, "https://twitter.com.example/KR_BlueArchive/status/1"))
        assertEquals(PAGE, check(ytPicture, "https://www.youtube.com/@someone"))
        assertEquals(PAGE, check(ytPicture, "https://www.youtube.com/watch?v=short"))
        assertEquals(PAGE, check(ytPicture, "https://m.youtube.com/watch?v=AbCdEfGhIjK"))
        assertEquals(PAGE, check(krPicture, "not an address"))
        assertEquals(
            PAGE,
            check(
                krPicture,
                "https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1" + "0".repeat(500),
            ),
        )
    }

    @Test
    fun `the X accounts are game accounts of the home's official links`() {
        val home = Files.readString(Path.of("../web/src/pages/HomeMonth.tsx"))
        val named = Regex("https://x\\.com/([A-Za-z0-9_]+)").findAll(home).map { it.groupValues[1] }.toSet()
        // The home also links a collaboration cafe; only the game's own accounts are picture sources.
        assertEquals(setOf("KR_BlueArchive", "Blue_ArchiveJP", "CAFE_MEMORIAL"), named)
        assertEquals(setOf("KR_BlueArchive", "Blue_ArchiveJP"), OfficialPictureSources.X_HANDLES)
    }

    private companion object {
        val PICTURE = OfficialPictureReason.PICTURE_NOT_ALLOWED
        val PAGE = OfficialPictureReason.PAGE_NOT_OFFICIAL
    }
}
