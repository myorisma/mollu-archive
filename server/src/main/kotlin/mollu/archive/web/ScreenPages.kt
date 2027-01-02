package mollu.archive.web

import mollu.archive.basedata.Difficulty
import mollu.archive.event.EventService
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.MULTI_FLOOR_RAIDS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.tactic.TacticRules
import mollu.archive.tactic.Visibility
import org.jooq.DSLContext
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import java.time.Instant

/** What the server answers for a screen address (plan 2026-12-31-search-opening, section 2). */
enum class ScreenAnswer {
    /** 200; a search engine may index it once the switch is open. */
    OPEN,

    /** 200, never indexed: a real screen that is not for search. */
    CLOSED,

    /** 404: no such screen, or no such student, boss, event or tactic. The page still goes out. */
    UNKNOWN,
}

/**
 * A screen address's answer and, for an open page, the head the server fills into `index.html`
 * (sections 3 and 4): the title the screen sets once its data is loaded, and the description.
 */
data class ScreenPage(
    val answer: ScreenAnswer,
    val title: String? = null,
    val description: String? = null,
)

/**
 * The screen's addresses: every route of the screen's router (`web/src/App.tsx`), and what each
 * answers. Nothing is open unless it is listed here as open, so a new screen is 404 until it is
 * added (screenTable.test.ts holds this table to the routes).
 *
 * Addresses keep their upper and lower case, as the router does; closing slashes are dropped, as
 * the screen's tidied path does. An id is matched in the form the API gives it: `/students/010`
 * is unknown.
 */
@Component
class ScreenPages(
    private val dsl: DSLContext,
    private val events: EventService,
) {
    private class Row(
        val pattern: String,
        val page: (List<String>) -> ScreenPage,
    ) {
        private val segments = pattern.split('/').drop(1)

        /** The values of the `{…}` segments, or null when [path] is not this row's. */
        fun match(path: List<String>): List<String>? {
            if (path.size != segments.size) return null
            val values = mutableListOf<String>()
            for ((segment, part) in segments.zip(path)) {
                if (segment.startsWith('{')) {
                    if (part.isEmpty()) return null
                    values += part
                } else if (segment != part) {
                    return null
                }
            }
            return values
        }
    }

    private val closed = { _: List<String> -> CLOSED }

    /** An open page whose title and description are the same for every visit. */
    private fun fixed(
        title: String,
        description: String = GENERAL,
    ) = { _: List<String> -> open(title, description) }

    // The first row that matches answers: a fixed address before the id beside it. The titles are
    // the screens' own; the descriptions keep 「비공식」 on every page (section 3).
    private val table =
        listOf(
            Row("/") { ScreenPage(ScreenAnswer.OPEN, SITE, GENERAL) },
            Row("/future", fixed("미래시", "블루 아카이브 한국 서버의 픽업과 이벤트 예상 일정. $UNOFFICIAL")),
            Row("/pickups", fixed("모집 추천", "다가오는 한국 픽업 학생을 일본 총력전·대결전 기록으로 추천. $UNOFFICIAL")),
            Row("/me", closed),
            Row("/me/tactics", closed),
            Row("/me/students", closed),
            Row("/me/recruitment", closed),
            Row("/me/recruitment/new", closed),
            Row("/me/recruitment/{bannerId}", closed),
            Row("/me/raids", closed),
            Row("/guides/recruitment", fixed("모집 규칙 정리")),
            Row("/terms", fixed("서비스 이용 약관")),
            Row("/privacy", fixed("개인정보 처리방침")),
            Row("/inquiry", closed),
            Row("/references", fixed("참고 자료")),
            Row("/news", fixed("몰루 아카이브 소식")),
            Row("/raids", fixed("시즌 정보", "블루 아카이브 총력전·대결전 시즌 일정과 보스. $UNOFFICIAL")),
            Row("/bosses", fixed("보스 정보", "블루 아카이브 보스 목록과 보스별 정보. $UNOFFICIAL")),
            Row("/raids/{bossKey}") { (key) -> boss(key) },
            Row("/raids/floor/{bossKey}") { (key) -> multiFloorRaid(key) },
            Row("/raids/drill/{dungeonType}") { (type) ->
                DRILL_NAMES[type]?.let { open(it, "블루 아카이브 종합전술시험 ${it}의 정보. $UNOFFICIAL") } ?: UNKNOWN
            },
            Row("/stats", fixed("보스 통계", "블루 아카이브 일본 서버 총력전·대결전의 플래티넘 컷, 점수 분포, 상위 클리어의 편성과 학생 사용률. $UNOFFICIAL")),
            Row("/stories/events", fixed("이벤트 스토리", "블루 아카이브 이벤트 목록과 이벤트별 정보. $UNOFFICIAL")),
            // On to the newest event's simulator.
            Row("/stories/events/treasure", closed),
            Row("/coupons", fixed("쿠폰", "지금 쓸 수 있는 블루 아카이브 쿠폰. $UNOFFICIAL")),
            Row("/stories/events/{eventId}") { (id) -> event(id) },
            // A tool, whose presets only the screen knows: closed for every event that exists.
            Row("/stories/events/{eventId}/treasure") { (id) ->
                if (event(id).answer == ScreenAnswer.UNKNOWN) UNKNOWN else CLOSED
            },
            Row("/students", fixed("학생부", "블루 아카이브 학생 목록과 학생별 정보. $UNOFFICIAL")),
            Row("/students/{studentId}") { (id) -> student(id) },
            Row("/tactics", fixed("택틱 목록", "블루 아카이브 총력전·대결전 공략 편성. $UNOFFICIAL")),
            Row("/tactics/new", closed),
            Row("/tactics/{publicId}") { (id) -> tactic(id) },
            Row("/tactics/{publicId}/edit", closed),
            Row("/tactics/{publicId}/preview", closed),
            Row("/tactics/{publicId}/popup", closed),
            Row("/admin/base-data", closed),
            Row("/admin/schedule", closed),
            Row("/admin/card-pictures", closed),
            Row("/admin/gimmicks", closed),
            Row("/admin/gimmick-proposals", closed),
            Row("/admin/inquiries", closed),
            Row("/admin/reports", closed),
            Row("/admin/settings", closed),
            Row("/stories/main", fixed("메인 스토리", "블루 아카이브 메인 스토리 목록과 공개일. $UNOFFICIAL")),
        )

    /** The answer for [path], the decoded path without the query. */
    fun answer(path: String): ScreenAnswer = page(path).answer

    /** The answer and head for [path], the decoded path without the query. */
    fun page(path: String): ScreenPage {
        val parts = tidy(path).split('/').drop(1)
        for (row in table) {
            val values = row.match(parts) ?: continue
            // Without the database the page still goes out: as a closed one, with the general head.
            return try {
                row.page(values)
            } catch (error: RuntimeException) {
                // No stack trace: with the database down every guest page would print one. The
                // pattern, not the raw path: this runs before the firewall, so the path may hold line breaks.
                log.warn("Could not look up the screen address {}: {}", row.pattern, error.toString())
                CLOSED
            }
        }
        return UNKNOWN
    }

    /** The open addresses without an id, in the table's order: the sitemap's fixed part. */
    fun openFixedPaths(): List<String> =
        table.filter { '{' !in it.pattern && it.page(emptyList()).answer == ScreenAnswer.OPEN }.map { it.pattern }

    private fun boss(key: String): ScreenPage {
        val name =
            dsl
                .select(BOSSES.NAME)
                .from(BOSSES)
                .where(BOSSES.KEY.eq(key))
                .fetchOne(BOSSES.NAME)
        return if (name == null) UNKNOWN else open(name, "블루 아카이브 보스 ${name}의 정보. $UNOFFICIAL")
    }

    /** The newest raid ID's name, as the page shows it. */
    private fun multiFloorRaid(key: String): ScreenPage {
        val r = MULTI_FLOOR_RAIDS
        val name =
            dsl
                .select(r.NAME)
                .from(r)
                .where(r.BOSS_KEY.eq(key))
                .orderBy(r.RAID_ID.desc())
                .limit(1)
                .fetchOne(r.NAME)
        return if (name == null) UNKNOWN else open(name, "블루 아카이브 제약해제결전 ${name}의 정보. $UNOFFICIAL")
    }

    private fun student(id: String): ScreenPage {
        if (!ID.matches(id)) return UNKNOWN
        val name =
            dsl
                .select(STUDENTS.NAME)
                .from(STUDENTS)
                .where(STUDENTS.ID.eq(id.toInt()))
                .fetchOne(STUDENTS.NAME)
        return if (name == null) UNKNOWN else open("$name · 학생부", "블루 아카이브 학생 ${name}의 정보. $UNOFFICIAL")
    }

    /** Open with a name, the one the API gives; without one the screen titles it 「이벤트 7」, so closed. */
    private fun event(id: String): ScreenPage {
        if (!ID.matches(id)) return UNKNOWN
        val runs = events.openedRuns(id.toInt(), Instant.now()) ?: return UNKNOWN
        val name = runs.firstNotNullOfOrNull { it.name }
        return if (name.isNullOrBlank()) CLOSED else open(name, "블루 아카이브 이벤트 스토리 ${name}의 정보. $UNOFFICIAL")
    }

    /**
     * By the API's rule for a guest ([TacticRules.readableBy]): public is open, shared by link is
     * closed, and private, hidden or deleted is unknown, so the status does not tell it exists. The
     * author's name is not in the head (section 3).
     */
    private fun tactic(publicId: String): ScreenPage {
        val row =
            dsl
                .select(TACTICS.VISIBILITY, TACTICS.TITLE, TACTICS.DIFFICULTY, BOSSES.NAME)
                .from(TACTICS)
                .join(BOSSES)
                .on(BOSSES.KEY.eq(TACTICS.BOSS_KEY))
                .where(TACTICS.PUBLIC_ID.eq(publicId), TacticRules.readableBy(null))
                .fetchOne() ?: return UNKNOWN
        if (row.value1() != Visibility.PUBLIC.code) return CLOSED
        // A public tactic always has a title (TacticValidator).
        val difficulty = DIFFICULTY_WORDS.getValue(Difficulty.entries.first { it.code == row.value3() })
        return open(row.value2()!!, "${row.value4()} $difficulty 공략 편성. $UNOFFICIAL")
    }

    companion object {
        private val log = LoggerFactory.getLogger(ScreenPages::class.java)

        /** A student or event id as the API writes it: no sign, no zeros in front. */
        private val ID = Regex("[1-9][0-9]{0,8}")

        const val SITE = "몰루 아카이브"

        /** Today's description in `index.html`. */
        private const val GENERAL = "블루 아카이브 게임 정보를 모아 두는 비공식 팬 아카이브"
        private const val UNOFFICIAL = "비공식 팬 아카이브"

        private val CLOSED = ScreenPage(ScreenAnswer.CLOSED)
        private val UNKNOWN = ScreenPage(ScreenAnswer.UNKNOWN)

        /** The screen's drill names by dungeon type code (web/src/labels.ts DRILL_NAMES). */
        private val DRILL_NAMES =
            mapOf("shooting" to "사격 시험", "defense" to "방어 시험", "destruction" to "돌파 시험", "escort" to "호위 시험")

        /** The screen's difficulty words (web/src/labels.ts DIFFICULTY_LABELS). */
        private val DIFFICULTY_WORDS =
            mapOf(
                Difficulty.NORMAL to "노멀",
                Difficulty.HARD to "하드",
                Difficulty.VERY_HARD to "베리하드",
                Difficulty.HARDCORE to "하드코어",
                Difficulty.EXTREME to "익스트림",
                Difficulty.INSANE to "인세인",
                Difficulty.TORMENT to "토먼트",
                Difficulty.LUNATIC to "루나틱",
            )

        private fun open(
            title: String,
            description: String,
        ) = ScreenPage(ScreenAnswer.OPEN, "$title · $SITE", description)

        /** [path] as the screen's router compares it: without closing slashes, "/" for the home. */
        fun tidy(path: String): String = path.trimEnd('/').ifEmpty { "/" }
    }
}
