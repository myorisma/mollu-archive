package mollu.archive.tactic

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_LIKES
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.tactic.document.CURRENT_SCHEMA_VERSION
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.TacticDocument
import org.jooq.ExecuteContext
import org.jooq.ExecuteListener
import org.jooq.JSON
import org.jooq.impl.DefaultExecuteListenerProvider
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Test 1 (plan step 8, section 7): `GET /me/tactics`, through MockMvc, the security filters and
 * the database. Only the member's own tactics, newest created first, ten a page; from the My
 * tactics card v7 (spec 7) with the party 1 preview and the boss pictures.
 */
class MyTacticApiTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    @Autowired
    lateinit var summaries: PartySummaryWriter

    private val json = JsonMapper.builder().build()

    private var author = 0L
    private var other = 0L

    @BeforeEach
    fun insertMembers() {
        author = insertMember("my-tactics-author")
        other = insertMember("my-tactics-other")
    }

    @Test
    fun `a member gets only their own tactics, newest created first, ten a page`() {
        // 23 of the author's, each made a minute after the one before and changed in the opposite
        // order (the change time does not count); two of another member's in between, which must not show.
        val base = OffsetDateTime.of(2026, 3, 1, 0, 0, 0, 0, ZoneOffset.UTC)
        val mine =
            (0 until 23).map { i ->
                val publicId = insert(author, title = "택틱$i")
                setCreatedAt(publicId, base.plusMinutes(i.toLong()))
                setUpdatedAt(publicId, base.plusDays(1).minusMinutes(i.toLong()))
                publicId
            }
        repeat(2) { i -> setCreatedAt(insert(other, title = "남의 택틱$i"), base.plusMinutes(10L + i)) }
        val newestFirst = mine.reversed()

        val first = page(null)
        assertEquals(1, first["page"].intValue())
        assertEquals(3, first["totalPages"].intValue())
        assertEquals(23, first["totalCount"].intValue())
        assertEquals(newestFirst.take(10), ids(first))
        assertEquals(first, page("1"))
        assertEquals(newestFirst.subList(10, 20), ids(page("2")))

        val last = page("3")
        assertEquals(newestFirst.takeLast(3), ids(last))
        assertEquals(3, last["page"].intValue())

        // Past the last page: no items, the same counts.
        val past = page("4")
        assertEquals(emptyList(), ids(past))
        assertEquals(4, past["page"].intValue())
        assertEquals(3, past["totalPages"].intValue())
        assertEquals(23, past["totalCount"].intValue())
        assertEquals(emptyList(), ids(page("2147483647")))
    }

    @Test
    fun `the same time is ordered by the newer row first`() {
        val at = OffsetDateTime.of(2026, 3, 1, 0, 0, 0, 0, ZoneOffset.UTC)
        val older = insert(author)
        val newer = insert(author)
        setCreatedAt(older, at)
        setCreatedAt(newer, at)
        assertEquals(listOf(newer, older), ids(page(null)))
    }

    @Test
    fun `an item has the card's fields, the hidden mark and the draft mark, and not the whole document`() {
        val publicId = insert(author, title = "보이는 제목")
        val createdAt = OffsetDateTime.of(2026, 3, 1, 9, 8, 7, 0, ZoneOffset.UTC)
        val updatedAt = OffsetDateTime.of(2026, 3, 2, 1, 2, 3, 456_000, ZoneOffset.UTC)
        setCreatedAt(publicId, createdAt)
        setUpdatedAt(publicId, updatedAt)
        setVisibility(publicId, Visibility.LINK)
        hide(publicId)
        dsl
            .update(TACTICS)
            .set(TACTICS.DRAFT, JSON.valueOf("""{"half":true}"""))
            .set(TACTICS.DRAFT_SAVED_AT, updatedAt)
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()

        val item = page(null)["items"][0]
        assertEquals(
            setOf(
                "publicId",
                "title",
                "boss",
                "content",
                "difficulty",
                "terrain",
                "armorType",
                "visibility",
                "hidden",
                "hiddenReason",
                "removedPictures",
                "hasDraft",
                "createdAt",
                "updatedAt",
                "partyCount",
                "score",
                "preview",
                "students",
                "likeCount",
                "liked",
            ),
            item.properties().map { it.key }.toSet(),
        )
        assertEquals(publicId, item["publicId"].stringValue())
        assertEquals("보이는 제목", item["title"].stringValue())
        assertEquals("테스트 숨김", item["hiddenReason"].stringValue())
        // No picture is stored for alpha: no addresses, the middle of the picture as the face, and scale 1.
        assertEquals(
            json.readTree(
                """{"key":"alpha","name":"보스 alpha","portraitUrl":null,"lobbyBgUrl":null,""" +
                    """"portraitFace":{"x":50,"y":50,"scale":1.0},"attackType":null}""",
            ),
            item["boss"],
        )
        assertEquals(createdAt.toInstant(), Instant.parse(item["createdAt"].stringValue()))
        assertEquals(0, item["partyCount"].intValue())
        assertTrue(item["score"].isNull)
        assertEquals(json.readTree("""{"members":[],"startSkills":[]}"""), item["preview"])
        assertEquals(json.readTree("[]"), item["students"])
        assertEquals(0, item["likeCount"].intValue())
        assertFalse(item["liked"].booleanValue())
        assertEquals("total_assault", item["content"].stringValue())
        assertEquals("insane", item["difficulty"].stringValue())
        assertEquals("link", item["visibility"].stringValue())
        assertTrue(item["hidden"].booleanValue())
        assertTrue(item["hasDraft"].booleanValue())
        assertEquals(updatedAt.toInstant(), Instant.parse(item["updatedAt"].stringValue()))

        val plain = insert(author)
        val plainItem = page(null)["items"].values().single { it["publicId"].stringValue() == plain }
        assertFalse(plainItem["hidden"].booleanValue())
        assertFalse(plainItem["hasDraft"].booleanValue())
        assertEquals("private", plainItem["visibility"].stringValue())
    }

    @Test
    fun `an item counts every like, of a private tactic too, and says whether the member liked it`() {
        val third = insertMember("my-tactics-third")
        val liked = insert(author)
        val notLiked = insert(author)
        val nobodys = insert(author)
        setVisibility(notLiked, Visibility.LINK)
        // The author liked their own private tactic, with another member; others liked the link one.
        like(liked, listOf(author, other))
        like(notLiked, listOf(other, third))

        val items = page(null)["items"].values().associateBy { it["publicId"].stringValue() }
        assertEquals(
            mapOf(liked to 2, notLiked to 2, nobodys to 0),
            items.mapValues { it.value["likeCount"].intValue() },
        )
        assertEquals(
            mapOf(liked to true, notLiked to false, nobodys to false),
            items.mapValues { it.value["liked"].booleanValue() },
        )
    }

    @Test
    fun `a stored document that no longer reads does not stop the list`() {
        val publicId = insert(author)
        val good = insert(author, document = TacticSamples.document())
        // A document the strict mapper refuses (an unknown property).
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf("""{"schemaVersion":2,"parties":[],"extra":1}"""))
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
        val items = page(null)["items"].values().associateBy { it["publicId"].stringValue() }
        assertEquals(setOf(publicId, good), items.keys)
        assertEquals(0, items.getValue(publicId)["partyCount"].intValue())
        assertEquals(json.readTree("""{"members":[],"startSkills":[]}"""), items.getValue(publicId)["preview"])
        assertEquals(2, items.getValue(good)["preview"]["members"].size())
    }

    @Test
    fun `the preview is party 1's filled slots in slot order, with the start skills, the party count and the score`() {
        val first =
            TacticSamples.party(
                // Written out of slot order: the preview sorts them.
                members =
                    listOf(
                        TacticSamples.member(Slot.SPECIAL2, TacticTestData.SPECIAL_20002, assist = true),
                        TacticSamples.member(Slot.STRIKER3, TacticTestData.STRIKER_9001),
                        TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_10001),
                    ),
                startSkills = listOf(TacticTestData.SPECIAL_20002, TacticTestData.STRIKER_10001),
            )
        val second =
            TacticSamples.party(
                members = listOf(TacticSamples.member(Slot.STRIKER1, TacticTestData.SAME_NAME_TANKER)),
            )
        val publicId =
            insert(author, document = TacticSamples.document(listOf(first, second, TacticSamples.emptyParty())))
        dsl
            .update(TACTICS)
            .set(TACTICS.SCORE, "39,123,456 (토먼트)")
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()

        val item = page(null)["items"][0]

        assertEquals(3, item["partyCount"].intValue())
        assertEquals("39,123,456 (토먼트)", item["score"].stringValue())
        assertEquals(
            json.readTree(
                """{"members":[
                  {"slot":1,"studentId":10001,"assist":false},
                  {"slot":3,"studentId":9001,"assist":false},
                  {"slot":6,"studentId":20002,"assist":true}],
                 "startSkills":[20002,10001]}""",
            ),
            item["preview"],
        )
        // The students of party 1 only, in id order, each as in the read response.
        assertEquals(listOf(9001, 10001, 20002), item["students"].values().map { it["id"].intValue() })
        val student = item["students"][1]
        assertEquals(
            setOf("id", "name", "tacticRole", "imageUrl", "formNo", "attackType", "hasUniqueItem"),
            student.properties().map { it.key }.toSet(),
        )
        assertEquals("학생10001", student["name"].stringValue())
        assertEquals("dealer", student["tacticRole"].stringValue())
        assertEquals("explosion", student["attackType"].stringValue())
    }

    @Test
    fun `a tactic with a draft shows its saved version`() {
        val publicId = insert(author, document = TacticSamples.document())
        dsl
            .update(TACTICS)
            .set(TACTICS.SCORE, "1000")
            .set(
                TACTICS.DRAFT,
                JSON.valueOf(
                    """{"score":"9999","document":{"schemaVersion":2,"parties":[{"members":[]},{"members":[]}]}}""",
                ),
            ).set(TACTICS.DRAFT_SAVED_AT, OffsetDateTime.now(ZoneOffset.UTC))
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()

        val item = page(null)["items"][0]

        assertTrue(item["hasDraft"].booleanValue())
        assertEquals(1, item["partyCount"].intValue())
        assertEquals("1000", item["score"].stringValue())
        assertEquals(
            listOf(TacticTestData.STRIKER_10001, TacticTestData.SPECIAL_20001),
            item["preview"]["members"].values().map { it["studentId"].intValue() },
        )
    }

    @Test
    fun `the portrait with its point and scale is the Insane art from INSANE up when there is one, else the banner`() {
        dsl.execute(
            "update bosses set banner_key = 'bosses/banner/alpha-0123456789ab.png', banner_face_x = 25, " +
                "banner_face_y = 60, insane_key = 'bosses/banner-insane/alpha-0123456789ab.png', " +
                "insane_face_x = 27, insane_face_y = 55, insane_scale = 0.75 where key = 'alpha'",
        )
        dsl.execute("update bosses set banner_key = 'bosses/banner/bravo-0123456789ab.png' where key = 'bravo'")
        val byDifficulty = Difficulty.entries.associateWith { insert(author, difficulty = it) }
        val bravo =
            insert(author, difficulty = Difficulty.LUNATIC, bossKey = TacticTestData.BRAVO, terrain = Terrain.INDOOR)

        val bosses = bosses()

        for ((difficulty, publicId) in byDifficulty) {
            val boss = bosses.getValue(publicId)
            if (difficulty in setOf(Difficulty.INSANE, Difficulty.TORMENT, Difficulty.LUNATIC)) {
                assertEquals("/images/bosses/banner-insane/alpha-0123456789ab.png", boss["portraitUrl"].stringValue())
                assertEquals(json.readTree("""{"x":27,"y":55,"scale":0.75}"""), boss["portraitFace"], difficulty.code)
            } else {
                assertEquals("/images/bosses/banner/alpha-0123456789ab.png", boss["portraitUrl"].stringValue())
                assertEquals(json.readTree("""{"x":25,"y":60,"scale":1.0}"""), boss["portraitFace"], difficulty.code)
            }
        }
        // bravo has no Insane art and no face point: the banner, and the middle.
        val bravoBoss = bosses.getValue(bravo)
        assertEquals("/images/bosses/banner/bravo-0123456789ab.png", bravoBoss["portraitUrl"].stringValue())
        assertEquals(json.readTree("""{"x":50,"y":50,"scale":1.0}"""), bravoBoss["portraitFace"])

        // A taken down Insane art gives way to the banner, with the banner's point and scale.
        dsl.execute("update bosses set insane_taken_down = true, banner_scale = 0.8 where key = 'alpha'")
        val insane = bosses().getValue(byDifficulty.getValue(Difficulty.INSANE))
        assertEquals("/images/bosses/banner/alpha-0123456789ab.png", insane["portraitUrl"].stringValue())
        assertEquals(json.readTree("""{"x":25,"y":60,"scale":0.8}"""), insane["portraitFace"])

        // A takedown flag on the banners' prefix leaves no picture at all.
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'bosses/banner/', 'test', now())",
        )
        val none = bosses().getValue(byDifficulty.getValue(Difficulty.INSANE))
        assertTrue(none["portraitUrl"].isNull)
        assertEquals(json.readTree("""{"x":50,"y":50,"scale":1.0}"""), none["portraitFace"])
    }

    @Test
    fun `the lobby background is the one of the tactic's terrain`() {
        dsl.execute(
            "insert into boss_lobby_backgrounds (boss_key, terrain, storage_key, source_url, copied_from) values " +
                "('alpha', 'street', 'bosses/lobby-bg/alpha/street-0123456789ab.png', 'upload', 'upload'), " +
                "('alpha', 'outdoor', 'bosses/lobby-bg/alpha/outdoor-0123456789ab.png', 'upload', 'upload')",
        )
        val street = insert(author, terrain = Terrain.STREET)
        val outdoor = insert(author, terrain = Terrain.OUTDOOR)
        val indoor = insert(author, terrain = Terrain.INDOOR)

        val bosses = bosses()

        assertEquals(
            "/images/bosses/lobby-bg/alpha/street-0123456789ab.png",
            bosses.getValue(street)["lobbyBgUrl"].stringValue(),
        )
        assertEquals(
            "/images/bosses/lobby-bg/alpha/outdoor-0123456789ab.png",
            bosses.getValue(outdoor)["lobbyBgUrl"].stringValue(),
        )
        assertTrue(bosses.getValue(indoor)["lobbyBgUrl"].isNull)

        // Taken down: the row, then the whole prefix.
        dsl.execute("update boss_lobby_backgrounds set taken_down = true where terrain = 'street'")
        val afterRow = bosses()
        assertTrue(afterRow.getValue(street)["lobbyBgUrl"].isNull)
        assertTrue(afterRow.getValue(outdoor)["lobbyBgUrl"].isTextual)
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) " +
                "values ('assets_taken_down', 'bosses/lobby-bg/', 'test', now())",
        )
        assertTrue(bosses().getValue(outdoor)["lobbyBgUrl"].isNull)
    }

    @Test
    fun `a page of ten reads with as many statements as a page of one`() {
        insert(author, document = TacticSamples.document())
        val one = statementsOf { page(null) }
        // Nine more, each with its own students, bosses and terrains.
        repeat(9) { i ->
            val members =
                listOf(
                    TacticSamples.member(
                        Slot.STRIKER1,
                        if (i % 2 ==
                            0
                        ) {
                            TacticTestData.STRIKER_9001
                        } else {
                            TacticTestData.SAME_NAME_DEALER
                        },
                    ),
                    TacticSamples.member(Slot.SPECIAL1, TacticTestData.SPECIAL_20002),
                )
            insert(
                author,
                document = TacticSamples.document(listOf(TacticSamples.party(members = members))),
                bossKey = if (i % 2 == 0) TacticTestData.ALPHA else TacticTestData.BRAVO,
                terrain = if (i % 2 == 0) Terrain.STREET else Terrain.INDOOR,
            )
        }
        val ten = statementsOf { assertEquals(10, ids(page(null)).size) }
        assertEquals(one, ten)
    }

    @Test
    fun `a member without tactics gets no pages`() {
        insert(other)
        val empty = page(null)
        assertEquals(emptyList(), ids(empty))
        assertEquals(1, empty["page"].intValue())
        assertEquals(0, empty["totalPages"].intValue())
        assertEquals(0, empty["totalCount"].intValue())
    }

    @Test
    fun `a page that is not a whole number of at least 1 is 400 invalidPage`() {
        for (bad in listOf("0", "-1", "abc", "1.5", "", " 1", "+1", "1e2", "99999999999")) {
            mockMvc
                .get("/api/v1/me/tactics") {
                    with(member(author))
                    param("page", bad)
                }.andExpect {
                    problem(400, "invalidPage")
                    jsonPath("$.detail") { value("The page is not a whole number of at least 1.") }
                }
        }
    }

    @Test
    fun `the list's filters and the visibility narrow the member's own tactics (direction md 41)`() {
        val base = OffsetDateTime.of(2026, 3, 1, 0, 0, 0, 0, ZoneOffset.UTC)
        val striker = TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_10001)
        val withStudent = TacticSamples.document(listOf(TacticSamples.party(members = listOf(striker))))
        val alpha = insert(author, bossKey = TacticTestData.ALPHA, document = withStudent)
        val bravo = insert(author, bossKey = TacticTestData.BRAVO, terrain = Terrain.STREET)
        val hard = insert(author, difficulty = Difficulty.HARD)
        listOf(alpha, bravo, hard).forEachIndexed { i, id -> setCreatedAt(id, base.plusMinutes(i.toLong())) }
        setVisibility(bravo, Visibility.LINK)
        setVisibility(hard, Visibility.PUBLIC)
        // Another member's tactic that matches every filter never shows.
        insert(other, bossKey = TacticTestData.ALPHA, document = withStudent)

        assertEquals(listOf(alpha), ids(page(mapOf("boss" to TacticTestData.ALPHA, "difficulty" to "insane"))))
        assertEquals(listOf(bravo), ids(page(mapOf("terrain" to "street"))))
        assertEquals(listOf(hard), ids(page(mapOf("difficulty" to "hard"))))
        assertEquals(listOf(alpha), ids(page(mapOf("include" to "10001"))))
        assertEquals(listOf(hard, bravo), ids(page(mapOf("exclude" to "10001"))))
        assertEquals(listOf(alpha), ids(page(mapOf("visibility" to "private"))))
        assertEquals(listOf(bravo), ids(page(mapOf("visibility" to "link"))))
        val public = page(mapOf("visibility" to "public"))
        assertEquals(listOf(hard), ids(public))
        assertEquals(1, public["totalCount"].intValue())
        // A hidden tactic counts by its own visibility.
        hide(bravo)
        assertEquals(listOf(bravo), ids(page(mapOf("visibility" to "link"))))
        // liked is not taken: left alone, as an unknown name.
        assertEquals(3, page(mapOf("liked" to "true"))["totalCount"].intValue())
    }

    /**
     * The list's other filters reach `/me/tactics` too (direction.md 41), and under each one another
     * member's tactic that matches it never shows. [query] is `name=value` pairs joined by `&`.
     */
    @ParameterizedTest(name = "{0}")
    @CsvSource(
        delimiter = '|',
        value = [
            "content=grand_assault | grand",
            "armorType=light | grand",
            "assist=${TacticTestData.STRIKER_9001} | grand",
            "include=${TacticTestData.STRIKER_9001} | grand",
            "include=${TacticTestData.STRIKER_10001}:5&gradeMatch=exact | grand",
            "include=${TacticTestData.STRIKER_10001}:5&gradeMatch=atMost | grand plain",
            "minParties=2 | grand",
            "maxParties=1 | plain",
        ],
    )
    fun `each other list filter narrows only the member's own tactics`(
        query: String,
        expected: String,
    ) {
        val base = OffsetDateTime.of(2026, 3, 1, 0, 0, 0, 0, ZoneOffset.UTC)

        fun member(
            slot: Slot,
            studentId: Int,
            star: Int,
            assist: Boolean = false,
        ) = TacticSamples.member(slot, studentId, assist, TacticSamples.spec(star = star))
        val wide =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        members =
                            listOf(
                                member(Slot.STRIKER1, TacticTestData.STRIKER_10001, star = 5),
                                member(Slot.STRIKER2, TacticTestData.STRIKER_9001, star = 3, assist = true),
                            ),
                    ),
                    TacticSamples.party(
                        members = listOf(member(Slot.STRIKER1, TacticTestData.STRIKER_10001, star = 5)),
                    ),
                ),
            )
        val narrow =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        members = listOf(member(Slot.STRIKER1, TacticTestData.STRIKER_10001, star = 3)),
                    ),
                ),
            )
        val made =
            mapOf(
                "grand" to
                    insert(
                        author,
                        document = wide,
                        content = Content.GRAND_ASSAULT,
                        armorType = ArmorType.LIGHT,
                    ),
                "plain" to insert(author, document = narrow),
            )
        made.values.forEachIndexed { i, id -> setCreatedAt(id, base.plusMinutes(i.toLong())) }
        insert(other, document = wide, content = Content.GRAND_ASSAULT, armorType = ArmorType.LIGHT)

        val parameters = query.split('&').associate { it.substringBefore('=') to it.substringAfter('=') }
        assertEquals(expected.split(' ').map(made::getValue).reversed(), ids(page(parameters)))
    }

    @Test
    fun `sort likes puts the most liked first, ties by created time, newest first`() {
        val base = OffsetDateTime.of(2026, 3, 1, 0, 0, 0, 0, ZoneOffset.UTC)
        val made = (0 until 4).map { i -> insert(author).also { setCreatedAt(it, base.plusMinutes(i.toLong())) } }
        like(made[0], listOf(author, other))
        like(made[1], listOf(other))
        like(made[2], listOf(author))
        // made[1] and made[2] tie on one like: the newer, made[2], first.
        assertEquals(listOf(made[0], made[2], made[1], made[3]), ids(page(mapOf("sort" to "likes"))))
        assertEquals(made.reversed(), ids(page(mapOf("sort" to "created"))))
        assertEquals(made.reversed(), ids(page(null)))
    }

    @Test
    fun `a filter it cannot take is 400 invalidFilter`() {
        for (bad in listOf(
            "sort" to "recent",
            "visibility" to "hidden",
            "visibility" to "",
            "difficulty" to "nope",
            "include" to "999999",
            "boss" to "no-such-boss",
            "minParties" to "0",
        )) {
            mockMvc
                .get("/api/v1/me/tactics") {
                    with(member(author))
                    param(bad.first, bad.second)
                }.andExpect { problem(400, "invalidFilter") }
        }
    }

    @Test
    fun `a visitor gets 401`() {
        mockMvc.get("/api/v1/me/tactics").andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
    }

    // ---- helpers ----

    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    /** A tactic with its party summary, as a save writes them. */
    @Test
    fun `my tactics take several types too`() {
        val light = insert(author, content = Content.GRAND_ASSAULT, armorType = ArmorType.LIGHT)
        val special = insert(author, content = Content.GRAND_ASSAULT, armorType = ArmorType.SPECIAL)
        insert(author)

        val page =
            json.readTree(
                mockMvc
                    .get("/api/v1/me/tactics") {
                        with(member(author))
                        param("armorType", "light", "special")
                    }.andExpect { status { isOk() } }
                    .andReturn()
                    .response
                    .getContentAsString(Charsets.UTF_8),
            )
        assertEquals(setOf(light, special), ids(page).toSet())
    }

    private fun insert(
        authorId: Long,
        title: String = "",
        document: TacticDocument = TacticDocument(CURRENT_SCHEMA_VERSION, emptyList()),
        difficulty: Difficulty = Difficulty.INSANE,
        bossKey: String = TacticTestData.ALPHA,
        terrain: Terrain = Terrain.OUTDOOR,
        content: Content? = null,
        armorType: ArmorType? = null,
    ): String {
        val tactic = newTactic(authorId, document)
        content?.let { tactic.content = it }
        armorType?.let { tactic.armorType = it }
        tactic.title = title
        tactic.difficulty = difficulty
        tactic.bossKey = bossKey
        tactic.terrain = terrain
        val saved = tactics.saveAndFlush(tactic)
        summaries.replace(saved.id!!, PartySummaries.from(document))
        return saved.publicId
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
                .set(TACTIC_LIKES.CREATED_AT, OffsetDateTime.of(2026, 3, 1, 0, 0, 0, 0, ZoneOffset.UTC))
                .execute()
        }
    }

    private fun setCreatedAt(
        publicId: String,
        at: OffsetDateTime,
    ) {
        dsl
            .update(TACTICS)
            .set(TACTICS.CREATED_AT, at)
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
    }

    /** The `boss` of every item of the first page, by public ID. */
    private fun bosses(): Map<String, JsonNode> =
        page(null)["items"].values().associate { it["publicId"].stringValue() to it["boss"] }

    /** How many SQL statements jOOQ runs during [block]. */
    private fun statementsOf(block: () -> Unit): Int {
        val configuration = dsl.configuration()
        val before = configuration.executeListenerProviders()
        val count = AtomicInteger()
        val listener =
            object : ExecuteListener {
                override fun executeStart(ctx: ExecuteContext) {
                    count.incrementAndGet()
                }
            }
        configuration.set(*before, DefaultExecuteListenerProvider(listener))
        try {
            block()
        } finally {
            configuration.set(*before)
        }
        return count.get()
    }

    private fun setUpdatedAt(
        publicId: String,
        at: OffsetDateTime,
    ) {
        dsl
            .update(TACTICS)
            .set(TACTICS.UPDATED_AT, at)
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()
    }

    private fun page(page: String?): JsonNode = page(listOfNotNull(page?.let { "page" to it }).toMap())

    private fun page(parameters: Map<String, String>): JsonNode =
        json.readTree(
            mockMvc
                .get("/api/v1/me/tactics") {
                    with(member(author))
                    parameters.forEach { (name, value) -> param(name, value) }
                }.andExpect { status { isOk() } }
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8),
        )

    private fun ids(page: JsonNode): List<String> = page["items"].values().map { it["publicId"].stringValue() }
}
