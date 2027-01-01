package mollu.archive.web

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.tactic.TacticDbTest
import mollu.archive.tactic.TacticRepository
import mollu.archive.tactic.TacticTestData
import mollu.archive.tactic.Visibility
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.web.servlet.get
import kotlin.test.assertEquals

/**
 * The head the server fills into `index.html` for an open page (plan 2026-12-31-search-opening,
 * sections 3 and 4): title, description and canonical. Closed and unknown pages keep the general
 * head; the `og:` tags never change. The data is made up.
 */
class ScreenHeadTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @BeforeEach
    fun events() {
        dsl.execute("truncate table game_events restart identity cascade")
        dsl.execute(
            "insert into game_events (event_id, run_type, jp_starts_at, jp_ends_at, name, created_at, updated_at) " +
                "values (961, 'first', '2026-01-01T02:00:00Z', '2026-01-15T02:00:00Z', '가짜 축제', now(), now())",
        )
    }

    private data class Head(
        val title: String?,
        val description: String?,
        val canonical: String?,
        val og: List<String>,
    )

    private fun head(path: String): Head {
        val html =
            mockMvc
                .get(path)
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8)
        val head = html.substringBefore("</head>")
        return Head(
            Regex("<title>(.*?)</title>").find(head)?.groupValues?.get(1),
            Regex("<meta name=\"description\" content=\"([^\"]*)\"").find(head)?.groupValues?.get(1),
            Regex("<link rel=\"canonical\" href=\"([^\"]*)\"").find(head)?.groupValues?.get(1),
            Regex("<meta property=\"og:[^>]*>").findAll(head).map { it.value }.toList(),
        )
    }

    private val general = "블루 아카이브 게임 정보를 모아 두는 비공식 팬 아카이브"
    private val og =
        listOf(
            "<meta property=\"og:title\" content=\"몰루 아카이브\" />",
            "<meta property=\"og:description\" content=\"$general\" />",
            "<meta property=\"og:url\" content=\"https://mollu-archive.app/\" />",
        )

    private fun assertHead(
        path: String,
        title: String,
        description: String,
        canonical: String,
    ) = assertEquals(Head(title, description, "https://mollu-archive.app$canonical", og), head(path), path)

    @Test
    fun `each kind of open page has its own title, description and canonical`() {
        val author = insertMember("head-author")
        val tactic = tactics.save(newTactic(author)).publicId
        setVisibility(tactic, Visibility.PUBLIC)
        dsl
            .update(TACTICS)
            .set(TACTICS.TITLE, "앞 공략")
            .where(TACTICS.PUBLIC_ID.eq(tactic))
            .execute()
        val student = TacticTestData.STRIKER_9001

        // The home is the welcome page, which MockMvc does not follow; search-head.spec.ts has it.
        assertHead(
            "/future",
            "미래시 · 몰루 아카이브",
            "블루 아카이브 한국 서버의 픽업과 이벤트 예상 일정. 비공식 팬 아카이브",
            "/future",
        )
        assertHead(
            "/students/?sort=name",
            "학생부 · 몰루 아카이브",
            "블루 아카이브 학생 목록과 학생별 정보. 비공식 팬 아카이브",
            "/students",
        )
        assertHead(
            "/students/$student",
            "학생$student · 학생부 · 몰루 아카이브",
            "블루 아카이브 학생 학생${student}의 정보. 비공식 팬 아카이브",
            "/students/$student",
        )
        assertHead(
            "/raids/${TacticTestData.ALPHA}",
            "보스 ${TacticTestData.ALPHA} · 몰루 아카이브",
            "블루 아카이브 보스 보스 ${TacticTestData.ALPHA}의 정보. 비공식 팬 아카이브",
            "/raids/${TacticTestData.ALPHA}",
        )
        assertHead(
            "/raids/drill/shooting",
            "사격 시험 · 몰루 아카이브",
            "블루 아카이브 종합전술시험 사격 시험의 정보. 비공식 팬 아카이브",
            "/raids/drill/shooting",
        )
        assertHead(
            "/stories/events/961",
            "가짜 축제 · 몰루 아카이브",
            "블루 아카이브 이벤트 스토리 가짜 축제의 정보. 비공식 팬 아카이브",
            "/stories/events/961",
        )
        // Boss alpha, insane (TacticDbTest.newTactic).
        assertHead(
            "/tactics/$tactic",
            "앞 공략 · 몰루 아카이브",
            "보스 ${TacticTestData.ALPHA} 인세인 공략 편성. 비공식 팬 아카이브",
            "/tactics/$tactic",
        )
        assertHead("/news", "몰루 아카이브 소식 · 몰루 아카이브", general, "/news")
        assertHead("/terms", "서비스 이용 약관 · 몰루 아카이브", general, "/terms")
    }

    @Test
    fun `a member's title is escaped`() {
        val author = insertMember("head-author")
        val tactic = tactics.save(newTactic(author)).publicId
        setVisibility(tactic, Visibility.PUBLIC)
        dsl
            .update(TACTICS)
            .set(TACTICS.TITLE, "<b>\"A&B\"</b>")
            .where(TACTICS.PUBLIC_ID.eq(tactic))
            .execute()

        assertEquals("&lt;b&gt;&quot;A&amp;B&quot;&lt;/b&gt; · 몰루 아카이브", head("/tactics/$tactic").title)
    }

    @Test
    fun `closed and unknown pages keep the general head`() {
        val author = insertMember("head-author")
        val link = tactics.save(newTactic(author)).publicId
        setVisibility(link, Visibility.LINK)
        dsl
            .update(TACTICS)
            .set(TACTICS.TITLE, "링크 공략")
            .where(TACTICS.PUBLIC_ID.eq(link))
            .execute()
        val private = tactics.save(newTactic(author)).publicId
        val hidden = tactics.save(newTactic(author)).publicId
        setVisibility(hidden, Visibility.PUBLIC)
        dsl
            .update(TACTICS)
            .set(TACTICS.TITLE, "숨긴 공략")
            .where(TACTICS.PUBLIC_ID.eq(hidden))
            .execute()
        hide(hidden)

        val unchanged = Head("test index", general, null, og)
        val paths = listOf("/me", "/tactics/new", "/nothing", "/students/9999")
        for (path in paths + listOf("/tactics/$link", "/tactics/$private", "/tactics/$hidden")) {
            assertEquals(unchanged, head(path), path)
        }
    }

    @Test
    fun `a filled page is never answered 304 by the file's date`() {
        // The head follows the data, not the file: a tactic renamed since must not keep its old title.
        mockMvc
            .get("/future") { header("If-Modified-Since", "Fri, 01 Jan 2100 00:00:00 GMT") }
            .andExpect {
                status { isOk() }
                header { doesNotExist("Last-Modified") }
            }
    }
}
