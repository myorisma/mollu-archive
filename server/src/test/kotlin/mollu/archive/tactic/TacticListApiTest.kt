package mollu.archive.tactic

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_LIKES
import mollu.archive.security.problem
import mollu.archive.tactic.document.Member
import mollu.archive.tactic.document.Party
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.Target
import mollu.archive.tactic.document.Timing
import org.jooq.JSON
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertAll
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.test.web.servlet.get
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.test.assertEquals

/**
 * Step 11, test 3: `GET /tactics`, the public list with its filters and sorting (plan sections 4
 * and 5), through MockMvc, the security filters and the database. The rows are written as a save
 * writes them (the document and its party summary); the visibility, the times and the likes are set
 * in SQL.
 */
@ExtendWith(OutputCaptureExtension::class)
class TacticListApiTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @Autowired
    lateinit var summaries: PartySummaryWriter

    private val json = JsonMapper.builder().build()

    private var author = 0L

    /** Minutes after [BASE]: each tactic is published later than the one before. */
    private var published = 0L

    @BeforeEach
    fun insertAuthor() {
        author = insertMember("list-author")
        published = 0
    }

    // ---- who is listed ----

    @Test
    fun `only public tactics that are not hidden are listed, the same for every viewer`() {
        val other = insertMember("list-other")
        val admin = insertMember("list-admin", role = "admin")
        val sessions: List<Pair<String, Cookie?>> =
            listOf(
                "visitor" to null,
                "author" to memberSessionCookie(author, Role.MEMBER),
                "other member" to memberSessionCookie(other, Role.MEMBER),
                "admin" to memberSessionCookie(admin, Role.ADMIN),
            )
        val publicIds =
            Visibility.entries
                .flatMap { visibility -> listOf(visibility to false, visibility to true) }
                .associateWith { (visibility, hidden) ->
                    tactic(visibility = visibility).also { if (hidden) hide(it) }
                }
        assertEquals(6, publicIds.size)
        val listed = listOf(publicIds.getValue(Visibility.PUBLIC to false))

        assertAll(
            sessions.map { (who, session) ->
                {
                    val answer = list(session = session)
                    assertEquals(listed, ids(answer), who)
                    assertEquals(1, answer["totalCount"].intValue(), who)
                    assertEquals(1, answer["totalPages"].intValue(), who)
                }
            },
        )
    }

    // ---- the columns ----

    @Test
    fun `each column filter keeps the tactics with that value, and filters add up`() {
        val plain = tactic()
        val bravo = tactic { it.bossKey = TacticTestData.BRAVO }
        val grand = tactic { it.content = Content.GRAND_ASSAULT }
        val street = tactic { it.terrain = Terrain.STREET }
        val light = tactic { it.armorType = ArmorType.LIGHT }
        val torment = tactic { it.difficulty = Difficulty.TORMENT }
        val season = tactic { it.seasonId = seasons.jpTotalAssault }
        val both =
            tactic {
                it.content = Content.GRAND_ASSAULT
                it.terrain = Terrain.STREET
            }
        val all = setOf(plain, bravo, grand, street, light, torment, season, both)

        assertListed(all)
        assertListed(setOf(bravo), "boss" to TacticTestData.BRAVO)
        assertListed(all - bravo, "boss" to TacticTestData.ALPHA)
        assertListed(setOf(grand, both), "content" to "grand_assault")
        assertListed(setOf(street, both), "terrain" to "street")
        assertListed(setOf(light), "armorType" to "light")
        assertListed(setOf(torment), "difficulty" to "torment")
        // The server tag and the season are no filters (spec v1.25): ignored like any unknown one.
        assertListed(all, "serverTag" to "kr")
        assertListed(all, "season" to seasons.globalGrandAssault.toString())
        assertListed(setOf(both), "content" to "grand_assault", "terrain" to "street")
        // A parameter the list does not know is left alone.
        assertListed(all, "utm_source" to "x")
    }

    // ---- the students ----

    @Test
    fun `include keeps the tactics with every one of the students, own or borrowed, in any party`() {
        val together = tactic(parties = listOf(listOf(own(A), own(B))))
        val apart = tactic(parties = listOf(listOf(own(A)), listOf(own(B))))
        val onlyA = tactic(parties = listOf(listOf(own(A))))
        val borrowedA = tactic(parties = listOf(listOf(assist(A), own(B))))

        assertListed(setOf(together, apart, onlyA, borrowedA), "include" to "$A")
        assertListed(setOf(together, apart, borrowedA), "include" to "$B")
        // Both: all of them, not any; one may be borrowed and the other one's own.
        assertListed(setOf(together, apart, borrowedA), "include" to "$A", "include" to "$B")
        assertListed(emptySet(), "include" to "$C")
    }

    @Test
    fun `an included student's grade holds on one slot, own or borrowed`() {
        val ownThree = tactic(parties = listOf(listOf(own(A, star = 3))))
        val borrowedFive = tactic(parties = listOf(listOf(assist(A, star = 5))))
        val ownThreeBorrowedFive = tactic(parties = listOf(listOf(own(A, star = 3)), listOf(assist(A, star = 5))))
        // Own with another grade and borrowed with none: no slot has both the student and the grade.
        val ownThreeBorrowedNone = tactic(parties = listOf(listOf(own(A, star = 3)), listOf(assist(A))))
        // The grade is another student's.
        tactic(parties = listOf(listOf(own(A), assist(B, star = 5))))

        assertListed(
            setOf(borrowedFive, ownThreeBorrowedFive),
            "include" to "$A:5",
            "gradeMatch" to "exact",
        )
        assertListed(
            setOf(ownThree, ownThreeBorrowedFive, ownThreeBorrowedNone),
            "include" to "$A:3",
            "gradeMatch" to "exact",
        )
        // Included and the assist at once, with grades that differ: one slot each.
        assertListed(
            setOf(ownThreeBorrowedFive),
            "include" to "$A:3",
            "assist" to "$A:5",
            "gradeMatch" to "exact",
        )
    }

    @Test
    fun `the liked filter's include counts a borrowed student too`() {
        val liker = insertMember("list-liker")
        val borrowed = tactic(parties = listOf(listOf(assist(A))))
        val without = tactic(parties = listOf(listOf(own(B))))
        like(borrowed, listOf(liker))
        like(without, listOf(liker))
        tactic(parties = listOf(listOf(assist(A))))

        val liked = list("liked" to "true", "include" to "$A", session = memberSessionCookie(liker, Role.MEMBER))

        assertEquals(listOf(borrowed), ids(liked))
    }

    @Test
    fun `exclude drops the tactics with any of the students in any slot, borrowed too`() {
        val ownA = tactic(parties = listOf(listOf(own(A))))
        val borrowedA = tactic(parties = listOf(listOf(assist(A), own(B))))
        val laterA = tactic(parties = listOf(listOf(own(B)), listOf(own(A))))
        val onlyB = tactic(parties = listOf(listOf(own(B))))
        val onlyC = tactic(parties = listOf(listOf(own(C))))

        assertListed(setOf(onlyB, onlyC), "exclude" to "$A")
        assertListed(setOf(onlyC), "exclude" to "$A", "exclude" to "$B")
        assertListed(setOf(ownA, borrowedA, laterA, onlyB, onlyC), "exclude" to "$D")
        assertListed(setOf(onlyB), "include" to "$B", "exclude" to "$A")
    }

    @Test
    fun `assist keeps the tactics that borrow the student`() {
        val ownA = tactic(parties = listOf(listOf(own(A))))
        val borrowedA = tactic(parties = listOf(listOf(assist(A))))
        val borrowedB = tactic(parties = listOf(listOf(assist(B), own(A))))
        val ownThenBorrowed = tactic(parties = listOf(listOf(own(A)), listOf(assist(A))))

        assertListed(setOf(borrowedA, ownThenBorrowed), "assist" to "$A")
        assertListed(setOf(borrowedB), "assist" to "$B")
        // The same student may be both included and the assist: the assist answers for both.
        assertListed(setOf(borrowedA, ownThenBorrowed), "include" to "$A", "assist" to "$A")
        assertListed(setOf(ownA, borrowedA, borrowedB, ownThenBorrowed), "include" to "$A")
    }

    @Test
    fun `a grade is compared as gradeMatch says, and a member without a grade never passes`() {
        val three = tactic(parties = listOf(listOf(own(A, star = 3))))
        val five = tactic(parties = listOf(listOf(own(A, star = 5))))
        val weapon2 = tactic(parties = listOf(listOf(own(A, star = 5, weaponStar = 2))))
        val none = tactic(parties = listOf(listOf(own(A))))

        // The default is atMost.
        assertListed(setOf(three, five), "include" to "$A:5")
        assertListed(setOf(three, five), "include" to "$A:5", "gradeMatch" to "atMost")
        assertListed(setOf(five), "include" to "$A:5", "gradeMatch" to "exact")
        assertListed(setOf(five, weapon2), "include" to "$A:5", "gradeMatch" to "atLeast")
        // The weapon's 2 stars are grade 7.
        assertListed(setOf(weapon2), "include" to "$A:7", "gradeMatch" to "exact")
        assertListed(setOf(three, five, weapon2), "include" to "$A:9")
        assertListed(emptySet(), "include" to "$A:2")
        // Without a grade on the student, gradeMatch changes nothing.
        assertListed(setOf(three, five, weapon2, none), "include" to "$A", "gradeMatch" to "exact")
    }

    @Test
    fun `one gradeMatch holds for every student with a grade, the assist included`() {
        val low = tactic(parties = listOf(listOf(own(A, star = 3), assist(B, star = 3))))
        val high = tactic(parties = listOf(listOf(own(A, star = 5), assist(B, star = 5))))
        val mixed = tactic(parties = listOf(listOf(own(A, star = 5), assist(B, star = 3))))
        // The grade is the borrowed slot's: one's own copy of the student does not answer for it.
        val ownHighBorrowedLow =
            tactic(parties = listOf(listOf(own(B, star = 5)), listOf(assist(B, star = 3), own(A, star = 3))))

        assertListed(setOf(low, mixed, ownHighBorrowedLow), "assist" to "$B:3", "gradeMatch" to "exact")
        assertListed(setOf(high), "include" to "$A:5", "assist" to "$B:5", "gradeMatch" to "atLeast")
        assertListed(setOf(high, mixed), "include" to "$A:5", "assist" to "$B", "gradeMatch" to "exact")
        assertListed(setOf(low, ownHighBorrowedLow), "include" to "$A:4", "assist" to "$B:4")
    }

    @Test
    fun `the party count is that of the parties with a student`() {
        val one = tactic(parties = listOf(listOf(own(A))))
        val two = tactic(parties = listOf(listOf(own(A)), listOf(own(B))))
        val twoAndEmpty = tactic(parties = listOf(emptyList(), listOf(own(A)), emptyList(), listOf(own(B))))
        val three = tactic(parties = listOf(listOf(own(A)), listOf(own(B)), listOf(own(C))))

        assertListed(setOf(two, twoAndEmpty, three), "minParties" to "2")
        assertListed(setOf(one, two, twoAndEmpty), "maxParties" to "2")
        assertListed(setOf(two, twoAndEmpty), "minParties" to "2", "maxParties" to "2")
        assertListed(setOf(one, two, twoAndEmpty, three), "minParties" to "1", "maxParties" to "20")
        assertListed(emptySet(), "minParties" to "4")
    }

    @Test
    fun `liked is the viewer's own like, and false for every item a visitor sees`() {
        val liker = insertMember("list-liker")
        val other = insertMember("list-other")
        val likedOne = tactic()
        val otherOne = tactic()
        val nobodys = tactic()
        like(likedOne, listOf(liker, other))
        like(otherOne, listOf(other))

        fun likedOf(page: JsonNode) = byId(page).mapValues { it.value["liked"].booleanValue() }

        val session = memberSessionCookie(liker, Role.MEMBER)
        assertEquals(
            mapOf(likedOne to true, otherOne to false, nobodys to false),
            likedOf(list(session = session)),
        )
        // The likes sort and a filter read the same flag.
        assertEquals(
            mapOf(likedOne to true, otherOne to false, nobodys to false),
            likedOf(list("sort" to "likes", "include" to "$A", session = session)),
        )
        assertEquals(
            mapOf(likedOne to true, otherOne to true, nobodys to false),
            likedOf(list(session = memberSessionCookie(other, Role.MEMBER))),
        )
        // A visitor: always present, always false; the counts are everyone's.
        val seen = list()
        assertEquals(mapOf(likedOne to false, otherOne to false, nobodys to false), likedOf(seen))
        assertEquals(
            mapOf(likedOne to 2, otherOne to 1, nobodys to 0),
            byId(seen).mapValues { it.value["likeCount"].intValue() },
        )
    }

    // ---- the order and the pages ----

    @Test
    fun `recent is the newest publication first, likes the most liked first and then the newest`() {
        val likers = (1..3).map { insertMember("list-liker-$it") }
        val oldest = tactic()
        val older = tactic()
        val newer = tactic()
        val newest = tactic()
        like(oldest, likers)
        like(older, likers.take(1))
        like(newer, likers.take(1))

        assertEquals(listOf(newest, newer, older, oldest), ids(list()))
        assertEquals(ids(list()), ids(list("sort" to "recent")))
        val liked = list("sort" to "likes")
        assertEquals(listOf(oldest, newer, older, newest), ids(liked))
        assertEquals(listOf(3, 1, 1, 0), liked["items"].values().map { it["likeCount"].intValue() })

        // The publish time decides, not the row's age or its last save; the same time, the newer row.
        publishedAt(oldest, BASE.plusYears(1))
        assertEquals(listOf(oldest, newest, newer, older), ids(list()))
        publishedAt(older, BASE.plusYears(1))
        assertEquals(listOf(older, oldest, newest, newer), ids(list()))
    }

    @Test
    fun `ten a page, with the counts of what matches`() {
        val street = (0 until 23).map { tactic { it.terrain = Terrain.STREET } }
        repeat(3) { tactic() }
        val newestFirst = street.reversed()
        val filter = "terrain" to "street"

        val first = list(filter)
        assertEquals(1, first["page"].intValue())
        assertEquals(3, first["totalPages"].intValue())
        assertEquals(23, first["totalCount"].intValue())
        assertEquals(newestFirst.take(10), ids(first))
        assertEquals(newestFirst.subList(10, 20), ids(list(filter, "page" to "2")))
        assertEquals(newestFirst.takeLast(3), ids(list(filter, "page" to "3")))
        val past = list(filter, "page" to "4")
        assertEquals(emptyList(), ids(past))
        assertEquals(23, past["totalCount"].intValue())
        assertEquals(emptyList(), ids(list(filter, "page" to "2147483647")))
        assertEquals(26, list()["totalCount"].intValue())

        val nothing = list("terrain" to "indoor")
        assertEquals(0, nothing["totalPages"].intValue())
        assertEquals(0, nothing["totalCount"].intValue())
    }

    // ---- what an item holds ----

    @Test
    fun `an item has the card's values from party 1, and no document`() {
        val gimmick = TacticSamples.gimmick("b1", TacticTestData.ALPHA_GIMMICK)
        val skill = TacticSamples.ex("b2", studentId = B, variant = "변형", target = Target.Student(C))
        val firstCard = TacticSamples.card("s2", TacticSamples.cost("6.5"), listOf(gimmick, skill), memo = "메모")
        val laterCard =
            TacticSamples.card("s3", blocks = listOf(TacticSamples.gimmick("b3", TacticTestData.COMMON_GIMMICK)))
        val document =
            TacticSamples.document(
                listOf(
                    TacticSamples.emptyParty(),
                    party(
                        listOf(own(A, star = 5), assist(D)),
                        listOf(TacticSamples.divider("s1"), firstCard, laterCard),
                    ),
                    party(listOf(own(E)), listOf(TacticSamples.card("s4", Timing.Auto))),
                ),
            )
        val publicId = tactic(document = document) { it.title = "보이는 제목" }

        val item = list()["items"][0]
        assertEquals(
            setOf(
                "publicId",
                "title",
                "boss",
                "content",
                "difficulty",
                "terrain",
                "armorType",
                "author",
                "likeCount",
                "liked",
                "publishedAt",
                "partyCount",
                "score",
                "preview",
                "students",
            ),
            item.properties().map { it.key }.toSet(),
        )
        assertEquals(publicId, item["publicId"].stringValue())
        assertEquals("보이는 제목", item["title"].stringValue())
        assertEquals(
            json.readTree(
                """{"key":"alpha","name":"보스 alpha","portraitUrl":null,"lobbyBgUrl":null,
                   "portraitFace":{"x":50,"y":50,"scale":1.0},"attackType":null}""",
            ),
            item["boss"],
        )
        assertEquals("total_assault", item["content"].stringValue())
        assertEquals("insane", item["difficulty"].stringValue())
        assertEquals("outdoor", item["terrain"].stringValue())
        assertEquals("heavy", item["armorType"].stringValue())
        assertEquals("테스트회원", item["author"]["displayName"].stringValue())
        assertEquals(0, item["likeCount"].intValue())
        assertFalse(item["liked"].booleanValue())
        assertEquals(BASE.plusMinutes(1).toInstant(), Instant.parse(item["publishedAt"].stringValue()))
        // The My tactics card: party 1 as it is (empty here), every party counted, no score.
        assertEquals(3, item["partyCount"].intValue())
        assertTrue(item["score"].isNull)
        assertEquals(json.readTree("""{"members":[],"startSkills":[]}"""), item["preview"])
        // Only the preview's students: nothing of the later parties or of any card (spec 14 item 74).
        assertEquals(0, item["students"].size())
    }

    @Test
    fun `each item names its own preview's students`() {
        val withCard =
            tactic(
                document =
                    TacticSamples.document(
                        listOf(
                            party(
                                listOf(own(A)),
                                listOf(
                                    TacticSamples.card(
                                        "s1",
                                        blocks = listOf(TacticSamples.gimmick("b1", TacticTestData.COMMON_GIMMICK)),
                                    ),
                                ),
                            ),
                        ),
                    ),
            )
        val withoutCard = tactic(parties = listOf(listOf(own(B))))

        val items = list()["items"].values().associateBy { it["publicId"].stringValue() }
        assertEquals(listOf(A), items.getValue(withCard)["students"].values().map { it["id"].intValue() })
        assertEquals(listOf(B), items.getValue(withoutCard)["students"].values().map { it["id"].intValue() })
    }

    @Test
    fun `an item has the My tactics card's preview, score and boss pictures, as a My tactics item`() {
        dsl.execute(
            "update bosses set banner_key = 'bosses/banner/alpha-0123456789ab.png', banner_face_x = 25, " +
                "banner_face_y = 60, insane_key = 'bosses/banner-insane/alpha-0123456789ab.png', " +
                "insane_face_x = 27, insane_face_y = 55, insane_scale = 0.75 where key = 'alpha'",
        )
        dsl.execute(
            "insert into boss_lobby_backgrounds (boss_key, terrain, storage_key, source_url, copied_from) values " +
                "('alpha', 'outdoor', 'bosses/lobby-bg/alpha/outdoor-0123456789ab.png', 'upload', 'upload')",
        )
        val first =
            TacticSamples.party(
                members =
                    listOf(
                        TacticSamples.member(Slot.SPECIAL1, E),
                        TacticSamples.member(Slot.STRIKER1, A),
                        TacticSamples.member(Slot.STRIKER2, D, assist = true),
                    ),
                startSkills = listOf(E, A),
            )
        val second = TacticSamples.party(members = listOf(TacticSamples.member(Slot.STRIKER1, B)))
        val insane = tactic(document = TacticSamples.document(listOf(first, second))) { it.score = "4,321만" }
        val hard =
            tactic {
                it.difficulty = Difficulty.HARD
                it.terrain = Terrain.STREET
            }

        val items = byId(list())

        val item = items.getValue(insane)
        assertEquals(2, item["partyCount"].intValue())
        assertEquals("4,321만", item["score"].stringValue())
        // Party 1's filled slots in slot order, numbered 1 to 6, and its start skills as written.
        assertEquals(
            json.readTree(
                """
                {"members":[{"slot":1,"studentId":$A,"assist":false},{"slot":2,"studentId":$D,"assist":true},
                  {"slot":5,"studentId":$E,"assist":false}],
                 "startSkills":[$E,$A]}
                """,
            ),
            item["preview"],
        )
        // The Insane art from INSANE up, and the lobby background of the tactic's terrain.
        assertEquals(
            json.readTree(
                """{"key":"alpha","name":"보스 alpha",
                   "portraitUrl":"/images/bosses/banner-insane/alpha-0123456789ab.png",
                   "lobbyBgUrl":"/images/bosses/lobby-bg/alpha/outdoor-0123456789ab.png",
                   "portraitFace":{"x":27,"y":55,"scale":0.75},"attackType":null}""",
            ),
            item["boss"],
        )
        // The banner below INSANE; no lobby background for the street.
        val hardBoss = items.getValue(hard)["boss"]
        assertEquals("/images/bosses/banner/alpha-0123456789ab.png", hardBoss["portraitUrl"].stringValue())
        assertEquals(json.readTree("""{"x":25,"y":60,"scale":1.0}"""), hardBoss["portraitFace"])
        assertTrue(hardBoss["lobbyBgUrl"].isNull)

        // A takedown flag on a prefix hides its pictures here too.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'bosses/lobby-bg/', 'test', now())",
        )
        assertTrue(byId(list()).getValue(insane)["boss"]["lobbyBgUrl"].isNull)
    }

    @Test
    fun `the read response's boss carries the card's three picture fields, the same as the item's`() {
        dsl.execute(
            "update bosses set banner_key = 'bosses/banner/alpha-0123456789ab.png', banner_face_x = 25, " +
                "banner_face_y = 60, insane_key = 'bosses/banner-insane/alpha-0123456789ab.png', " +
                "insane_face_x = 27, insane_face_y = 55, insane_scale = 0.75 where key = 'alpha'",
        )
        dsl.execute(
            "insert into boss_lobby_backgrounds (boss_key, terrain, storage_key, source_url, copied_from) values " +
                "('alpha', 'outdoor', 'bosses/lobby-bg/alpha/outdoor-0123456789ab.png', 'upload', 'upload')",
        )
        val insane = tactic()
        val hard =
            tactic {
                it.difficulty = Difficulty.HARD
                it.terrain = Terrain.STREET
            }
        val bare = tactic { it.bossKey = TacticTestData.BRAVO }
        val fields = listOf("portraitUrl", "lobbyBgUrl", "portraitFace")

        fun assertSameAsCard(publicId: String) {
            val card = byId(list()).getValue(publicId)["boss"]
            val boss = read(publicId)["boss"]
            fields.forEach { assertTrue(boss.has(it), "$publicId $it") }
            assertEquals(fields.map { card[it] }, fields.map { boss[it] }, publicId)
        }

        // The Insane art and the lobby background of the tactic's terrain.
        val insaneBoss = read(insane)["boss"]
        assertEquals("/images/bosses/banner-insane/alpha-0123456789ab.png", insaneBoss["portraitUrl"].stringValue())
        assertEquals("/images/bosses/lobby-bg/alpha/outdoor-0123456789ab.png", insaneBoss["lobbyBgUrl"].stringValue())
        assertEquals(json.readTree("""{"x":27,"y":55,"scale":0.75}"""), insaneBoss["portraitFace"])
        // The other boss fields stay.
        assertEquals("alpha", insaneBoss["key"].stringValue())
        assertTrue(insaneBoss.has("armorType") && insaneBoss.has("subArmorType"))
        // The banner below INSANE; no lobby background for the street.
        val hardBoss = read(hard)["boss"]
        assertEquals("/images/bosses/banner/alpha-0123456789ab.png", hardBoss["portraitUrl"].stringValue())
        assertTrue(hardBoss["lobbyBgUrl"].isNull)
        // A boss without pictures: both null, kept in the body, and the face at the center.
        val bareBoss = read(bare)["boss"]
        assertTrue(bareBoss["portraitUrl"].isNull)
        assertTrue(bareBoss["lobbyBgUrl"].isNull)
        assertEquals(json.readTree("""{"x":50,"y":50,"scale":1.0}"""), bareBoss["portraitFace"])
        listOf(insane, hard, bare).forEach { assertSameAsCard(it) }

        // A takedown flag on a prefix hides its pictures here too, as on the card.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'bosses/banner-insane/', 'test', now())",
        )
        val takenDown = read(insane)["boss"]
        assertEquals("/images/bosses/banner/alpha-0123456789ab.png", takenDown["portraitUrl"].stringValue())
        assertEquals(json.readTree("""{"x":25,"y":60,"scale":1.0}"""), takenDown["portraitFace"])
        assertSameAsCard(insane)
    }

    @Test
    fun `the boss's attack type is the one for the tactic's difficulty, on the card and the read response`() {
        dsl.execute("update bosses set attack_type = 'normal', attack_type_insane = 'pierce' where key = 'alpha'")
        val cases =
            mapOf(
                tactic { it.difficulty = Difficulty.EXTREME } to "normal",
                tactic() to "pierce",
                tactic { it.difficulty = Difficulty.TORMENT } to "pierce",
                tactic { it.bossKey = TacticTestData.BRAVO } to null,
            )
        val cards = byId(list())
        for ((publicId, expected) in cases) {
            for (boss in listOf(cards.getValue(publicId)["boss"], read(publicId)["boss"])) {
                assertEquals(expected, boss["attackType"].takeUnless { it.isNull }?.stringValue(), publicId)
            }
        }
    }

    // ---- refusals ----

    @Test
    fun `several types keep a tactic of any of them, a repeated one counts once (spec 8)`() {
        val heavy = tactic()
        val light = tactic { it.armorType = ArmorType.LIGHT }
        val special = tactic { it.armorType = ArmorType.SPECIAL }

        assertListed(setOf(light, special), "armorType" to "light", "armorType" to "special")
        assertListed(setOf(light), "armorType" to "light", "armorType" to "light")
        assertListed(
            setOf(heavy, light, special),
            "armorType" to "heavy",
            "armorType" to "light",
            "armorType" to "special",
        )
        assertListed(setOf(heavy), "armorType" to "heavy")
        refused("invalidFilter", listOf("armorType" to "light", "armorType" to "x"))
    }

    @Test
    fun `a value that is not valid is 400 invalidFilter`() {
        val bad: List<List<Pair<String, String>>> =
            listOf(
                listOf("content" to "raid"),
                listOf("content" to ""),
                listOf("content" to "TOTAL_ASSAULT"),
                listOf("terrain" to "sea"),
                listOf("armorType" to "x"),
                listOf("difficulty" to "x"),
                listOf("boss" to ""),
                listOf("boss" to "nobody"),
                listOf("boss" to "a".repeat(33)),
                listOf("boss" to "a\u0000"),
                listOf("boss" to "alpha", "boss" to "alpha"),
                listOf("include" to ""),
                listOf("include" to "abc"),
                listOf("include" to "-1"),
                // A comma is not a list: repeat the parameter.
                listOf("include" to "$A,$B"),
                listOf("include" to "99999"),
                listOf("include" to "$A:0"),
                listOf("include" to "$A:10"),
                listOf("include" to "$A:"),
                listOf("include" to "$A:5:5"),
                listOf("include" to "$A", "include" to "$A:5"),
                listOf("exclude" to "99999"),
                listOf("exclude" to "$A:5"),
                listOf("exclude" to "$A", "exclude" to "$A"),
                listOf("include" to "$A", "exclude" to "$A"),
                listOf("assist" to "$A", "exclude" to "$A"),
                listOf("assist" to "$A", "assist" to "$B"),
                listOf("assist" to "99999"),
                listOf("assist" to "x"),
                listOf("gradeMatch" to "about"),
                listOf("minParties" to "0"),
                listOf("minParties" to "21"),
                listOf("maxParties" to "x"),
                listOf("minParties" to "3", "maxParties" to "2"),
                listOf("sort" to "oldest"),
            )
        assertAll(bad.map { parameters -> { refused("invalidFilter", parameters) } })
    }

    @Test
    fun `a page that is not a whole number of at least 1 is 400 invalidPage`() {
        val bad = listOf("0", "-1", "abc", "1.5", "", " 1", "+1", "1e2", "99999999999")
        assertAll(bad.map { page -> { refused("invalidPage", listOf("page" to page)) } })
        refused("invalidPage", listOf("page" to "1", "page" to "2"))
    }

    @Test
    fun `twenty included and twenty excluded students are the most`() {
        // 20 to include from 보스 통계's 「이 편성 택틱 찾기」 (spec 8, 보스 통계); 10 until then.
        val extra = (30001..30042).toList()
        extra.forEach { insertStudent(it) }
        val included = extra.take(21).map { "include" to "$it" }
        val excluded = extra.drop(21).map { "exclude" to "$it" }
        assertEquals(21, excluded.size)

        list(*(included.take(20) + excluded.take(20)).toTypedArray())
        refused("invalidFilter", included)
        refused("invalidFilter", excluded)
    }

    // ---- a stored document that no longer reads back ----

    @Test
    fun `an unreadable document empties its own card preview and is logged without its content`(
        output: CapturedOutput,
    ) {
        val good = tactic()
        val broken = tactic()
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf("""{"schemaVersion":2,"parties":[],"leakedField":"leaked-text"}"""))
            .where(TACTICS.PUBLIC_ID.eq(broken))
            .execute()

        val answer = list()

        assertEquals(listOf(broken, good), ids(answer))
        assertEquals(2, answer["totalCount"].intValue())
        val (emptied, kept) = answer["items"].values().toList()
        assertEquals("제목", emptied["title"].stringValue())
        assertEquals(0, emptied["preview"]["members"].size())
        assertEquals(0, emptied["students"].size())
        assertEquals(1, kept["preview"]["members"].size())
        val warnings = output.all.lines().filter { "Unreadable document" in it }
        assertEquals(1, warnings.size)
        assertTrue("$broken: UnrecognizedPropertyException at *;" in warnings.single(), warnings.single())
        assertFalse("leaked" in warnings.single(), warnings.single())
    }

    // ---- helpers ----

    private fun own(
        studentId: Int,
        star: Int? = null,
        weaponStar: Int? = null,
    ): Member = member(studentId, false, star, weaponStar)

    private fun assist(
        studentId: Int,
        star: Int? = null,
    ): Member = member(studentId, true, star, null)

    /** The slot is set by [party]. */
    private fun member(
        studentId: Int,
        assist: Boolean,
        star: Int?,
        weaponStar: Int?,
    ): Member {
        val spec =
            if (star == null &&
                weaponStar == null
            ) {
                null
            } else {
                TacticSamples.spec(star = star, weaponStar = weaponStar)
            }
        return TacticSamples.member(Slot.STRIKER1, studentId, assist, spec)
    }

    private fun party(
        members: List<Member>,
        steps: List<Step> = emptyList(),
    ): Party =
        TacticSamples.party(
            members = members.mapIndexed { i, member -> member.copy(slot = Slot.entries[i]) },
            startSkills = emptyList(),
            steps = steps,
        )

    /**
     * A tactic published one minute after the one before (unless [visibility] says it is not
     * public), with its party summary.
     */
    private fun tactic(
        parties: List<List<Member>> = listOf(listOf(own(A))),
        document: TacticDocument = TacticSamples.document(parties.map { party(it) }),
        visibility: Visibility = Visibility.PUBLIC,
        set: (Tactic) -> Unit = {},
    ): String {
        val row = newTactic(author, document)
        row.title = "제목"
        set(row)
        val saved = tactics.saveAndFlush(row)
        summaries.replace(saved.id!!, PartySummaries.from(document))
        if (visibility != Visibility.PRIVATE) setVisibility(saved.publicId, visibility)
        if (visibility == Visibility.PUBLIC) publishedAt(saved.publicId, BASE.plusMinutes(++published))
        return saved.publicId
    }

    private fun publishedAt(
        publicId: String,
        at: OffsetDateTime,
    ) {
        dsl
            .update(TACTICS)
            .set(TACTICS.PUBLISHED_AT, at)
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
    }

    private fun like(
        publicId: String,
        members: List<Long>,
    ) {
        val id = dsl.fetchValue(TACTICS.ID, TACTICS.PUBLIC_ID.eq(publicId))!!
        members.forEach {
            dsl
                .insertInto(TACTIC_LIKES)
                .set(TACTIC_LIKES.USER_ID, it)
                .set(TACTIC_LIKES.TACTIC_ID, id)
                .set(TACTIC_LIKES.CREATED_AT, BASE)
                .execute()
        }
    }

    private fun insertStudent(id: Int) {
        dsl
            .insertInto(STUDENTS)
            .set(STUDENTS.ID, id)
            .set(STUDENTS.ORIGIN, "manual")
            .set(STUDENTS.NAME, "학생$id")
            .set(STUDENTS.ROLE, "striker")
            .set(STUDENTS.ATTACK_TYPE, "explosion")
            .set(STUDENTS.DEFENSE_TYPE, "light")
            .set(STUDENTS.RELEASED_JP, true)
            .set(STUDENTS.RELEASED_GLOBAL, true)
            .set(STUDENTS.CREATED_AT, BASE)
            .set(STUDENTS.UPDATED_AT, BASE)
            .execute()
    }

    private fun list(
        vararg parameters: Pair<String, String>,
        session: Cookie? = null,
    ): JsonNode =
        json.readTree(
            mockMvc
                .get("/api/v1/tactics") {
                    parameters.forEach { (name, value) -> param(name, value) }
                    session?.let { cookie(it) }
                }.andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )

    /** `GET /tactics/{publicId}` as a visitor: the tactics here are public. */
    private fun read(publicId: String): JsonNode =
        json.readTree(
            mockMvc
                .get("/api/v1/tactics/$publicId")
                .andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )

    private fun ids(page: JsonNode): List<String> = page["items"].values().map { it["publicId"].stringValue() }

    private fun byId(page: JsonNode): Map<String, JsonNode> =
        page["items"].values().associateBy { it["publicId"].stringValue() }

    /** The list under [parameters] holds exactly [expected] (fewer than a page), and counts them. */
    private fun assertListed(
        expected: Set<String>,
        vararg parameters: Pair<String, String>,
    ) {
        val sent = parameters.toList()
        val answer = list(*parameters)
        assertEquals(expected, ids(answer).toSet(), "$sent")
        assertEquals(expected.size, answer["totalCount"].intValue(), "totalCount of $sent")
    }

    private fun refused(
        code: String,
        parameters: List<Pair<String, String>>,
    ) {
        val result =
            mockMvc.get("/api/v1/tactics") {
                parameters.groupBy({ it.first }, { it.second }).forEach { (name, values) ->
                    param(name, *values.toTypedArray())
                }
            }
        try {
            result.andExpect { problem(400, code) }
        } catch (error: AssertionError) {
            throw AssertionError("$parameters: ${error.message}", error)
        }
    }

    private companion object {
        val BASE: OffsetDateTime = OffsetDateTime.of(2026, 3, 1, 0, 0, 0, 0, ZoneOffset.UTC)

        const val A = TacticTestData.STRIKER_10001
        const val B = TacticTestData.STRIKER_9001
        const val C = TacticTestData.SAME_NAME_TANKER
        const val D = TacticTestData.SAME_NAME_DEALER
        const val E = TacticTestData.SPECIAL_20001
    }
}
