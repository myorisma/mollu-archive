package mollu.archive.tactic

import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_PARTIES
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticSummaryOracle.PartyRow
import mollu.archive.tactic.document.Potential
import mollu.archive.tactic.document.SkillLevels
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import mollu.archive.tactic.document.Target
import org.jooq.JSON
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.test.web.servlet.request.RequestPostProcessor
import tools.jackson.databind.JsonNode
import tools.jackson.databind.exc.InvalidTypeIdException
import tools.jackson.databind.json.JsonMapper
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The tactic API through MockMvc, the security filters and the database (plan step 6, section 9,
 * test 6; test 8's summary oracle runs after each save). A member request is
 * `user(<number of a member row this test made>)`; writes carry the CSRF token as the screen sends
 * it ([withCsrf]).
 */
class TacticApiTest : TacticDbTest() {
    /** Reads the answers. Numbers become the same nodes as the expected trees read with it. */
    private val json = JsonMapper.builder().build()

    private var author = 0L
    private var other = 0L

    @BeforeEach
    fun insertMembers() {
        author = insertMember("tactic-api-author", displayName = "작성자")
        other = insertMember("tactic-api-other", displayName = "다른회원")
    }

    // ---- create ----

    @Test
    fun `create makes a private tactic with revision 0 and an empty document`() {
        val at = freezeClock()

        val response =
            mockMvc
                .post("/api/v1/tactics") {
                    with(member(author))
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = CREATE_BODY
                }.andExpect {
                    status { isCreated() }
                    content { contentTypeCompatibleWith(MediaType.APPLICATION_JSON) }
                    jsonPath("$.revision") { value(0) }
                }.andReturn()
                .response
        val publicId = body(response)["publicId"].asString()
        assertTrue(Regex("^[A-Za-z0-9_-]{22}$").matches(publicId), publicId)
        assertEquals("/api/v1/tactics/$publicId", response.getHeader("Location"))

        val read = read(publicId, member(author))
        assertEquals("private", read["visibility"].asString())
        assertTrue(read["mine"].asBoolean())
        assertFalse(read["hidden"].asBoolean())
        assertFalse(read["isFork"].asBoolean())
        assertEquals("작성자", read["author"]["displayName"].asString())
        assertEquals("보스 alpha 택틱", read["tactic"]["title"].asString())
        assertEquals("alpha", read["tactic"]["bossKey"].asString())
        assertEquals("insane", read["tactic"]["difficulty"].asString())
        assertEquals(json.readTree("""{"schemaVersion":2,"parties":[]}"""), read["tactic"]["document"])
        assertEquals(0, read["gimmicks"].size())
        assertEquals(at, Instant.parse(read["createdAt"].asString()))
        assertEquals(at, Instant.parse(read["updatedAt"].asString()))
        assertTrue(read["publishedAt"].isNull)
        // Neither the revision nor the draft in the read answer.
        assertFalse(read.has("revision"))
        assertFalse(read.has("draft"))

        val edit = edit(publicId)
        assertEquals(0, edit["revision"].asLong())
        assertEquals(at, Instant.parse(edit["updatedAt"].asString()))
        assertTrue(edit["draft"].isNull)
        assertTrue(edit["draftSavedAt"].isNull)
    }

    @Test
    fun `create refuses boss conditions that break spec 6_5, and an unknown property`() {
        fun refused(
            body: String,
            reason: String,
            path: String,
        ) {
            val response =
                mockMvc
                    .post("/api/v1/tactics") {
                        with(member(author))
                        with(mockMvc.withCsrf())
                        contentType = MediaType.APPLICATION_JSON
                        content = body
                    }.andExpect { problem(400, "tacticRejected") }
                    .andReturn()
                    .response
            assertEquals(listOf(reason to path), errors(response), body)
        }
        refused(CREATE_BODY.replace("\"alpha\"", "\"zulu\""), "unknownBoss", "/bossKey")
        refused(CREATE_BODY.replace("\"outdoor\"", "\"indoor\""), "terrainNotForBoss", "/terrain")
        refused(CREATE_BODY.replace("}", ",\"extra\":1}"), "unknownProperty", "/extra")
        refused(CREATE_BODY.replace("\"insane\"", "0"), "invalidValue", "/difficulty")
        val longTitle = "a".repeat(TacticLimits.TITLE + 1)
        refused(CREATE_BODY.replace("}", ",\"title\":\"$longTitle\"}"), "tooLong", "/title")
        refused(CREATE_BODY.replace("}", ",\"title\":\"줄\\n바꿈\"}"), "invalidText", "/title")
        refused(CREATE_BODY.replace("}", ",\"title\":1}"), "invalidValue", "/title")
        assertEquals(0, dsl.fetchCount(TACTICS))
    }

    @Test
    fun `create keeps the typed title and names an untitled tactic after its boss`() {
        fun titleOf(request: String): String {
            val response =
                mockMvc
                    .post("/api/v1/tactics") {
                        with(member(author))
                        with(mockMvc.withCsrf())
                        contentType = MediaType.APPLICATION_JSON
                        content = request
                    }.andExpect { status { isCreated() } }
                    .andReturn()
                    .response
            return read(body(response)["publicId"].asString(), member(author))["tactic"]["title"].asString()
        }
        assertEquals("비나 공략", titleOf(CREATE_BODY.replace("}", ",\"title\":\"비나 공략\"}")))
        assertEquals("보스 alpha 택틱", titleOf(CREATE_BODY.replace("}", ",\"title\":\"\"}")))
        assertEquals("보스 alpha 택틱", titleOf(CREATE_BODY.replace("}", ",\"title\":\"  \"}")))
        assertEquals("보스 alpha 택틱", titleOf(CREATE_BODY.replace("}", ",\"title\":null}")))
        assertEquals("보스 alpha 택틱", titleOf(CREATE_BODY))
    }

    @Test
    fun `create needs a member and the CSRF token`() {
        mockMvc
            .post("/api/v1/tactics") {
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = CREATE_BODY
            }.andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .post("/api/v1/tactics") {
                with(member(author))
                contentType = MediaType.APPLICATION_JSON
                content = CREATE_BODY
            }.andExpect { problem(403, SecurityProblems.CSRF) }
        assertEquals(0, dsl.fetchCount(TACTICS))
    }

    // ---- save and read ----

    @Test
    fun `the spec 6_3 example saves, reads back as the same tree and names its gimmicks`() {
        val publicId = create()

        save(publicId, saveBody(0)).andExpect {
            status { isOk() }
            content { contentTypeCompatibleWith(MediaType.APPLICATION_JSON) }
            jsonPath("$.revision") { value(1) }
            // No warnings since step 8: a composition break is refused (spec 6.5).
            jsonPath("$.warnings") { doesNotExist() }
        }

        val read = read(publicId, member(author))
        assertEquals(json.readTree(TacticExample.json), read["tactic"]["document"])
        // Gimmick 32 is switched off and still named; 31 is not a player action, 32 is.
        assertEquals(
            json.readTree(
                """[{"id":31,"name":"기믹31","playerAction":false,"arrowBefore":false,"studentTarget":false},""" +
                    """{"id":32,"name":"기믹32","playerAction":true,"arrowBefore":false,"studentTarget":false}]""",
            ),
            read["gimmicks"],
        )
        val id = tacticId(publicId)
        TacticSummaryOracle.assertSummaryMatchesDocument(dsl, id)
        assertEquals(listOf(PartyRow(1, "10001-20001")), TacticSummaryOracle.stored(dsl, id).first)
    }

    // ---- the names the read screen shows (plan step 7, section 3.2) ----

    @Test
    fun `the read names the students, the boss and the season it points at`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }

        val read = read(publicId, member(author))
        assertEquals(
            json.readTree(
                """[{"id":10001,"name":"학생10001","tacticRole":"dealer","imageUrl":null,"formNo":null,""" +
                    """"attackType":"explosion","hasUniqueItem":true},""" +
                    """{"id":20001,"name":"학생20001","tacticRole":"supporter","imageUrl":null,"formNo":null,""" +
                    """"attackType":"explosion","hasUniqueItem":false}]""",
            ),
            read["students"],
        )
        assertEquals(
            json.readTree(
                """{"key":"alpha","name":"보스 alpha","armorType":"heavy","subArmorType":"light",
                   "portraitUrl":null,"lobbyBgUrl":null,"portraitFace":{"x":50,"y":50,"scale":1.0},
                   "attackType":null}""",
            ),
            read["boss"],
        )

        save(publicId, saveBody(1, extra = ""","seasonId":${seasons.jpTotalAssault}""")).andExpect {
            status { isOk() }
        }
        assertEquals(
            json.readTree("""{"id":${seasons.jpTotalAssault},"jpDisplay":"T1","globalDisplay":"1"}"""),
            read(publicId, member(author))["season"],
        )
    }

    @Test
    fun `a student only in a target or a start skill is named too`() {
        // 20002 is only a target. A start skill is always a member (6.5), so the members already
        // name it; studentsOf gathers the start skills anyway.
        val publicId = create()
        save(publicId, saveBody(0, TacticReadDocuments.twoParties)).andExpect { status { isOk() } }

        val students = read(publicId, member(author))["students"]
        assertEquals(
            listOf(
                TacticTestData.STRIKER_9001,
                TacticTestData.STRIKER_10001,
                TacticTestData.SAME_NAME_TANKER,
                TacticTestData.SAME_NAME_DEALER,
                TacticTestData.SPECIAL_20001,
                TacticTestData.SPECIAL_20002,
            ),
            students.values().map { it["id"].asInt() },
        )
        assertEquals("학생20002", students.single { it["id"].asInt() == TacticTestData.SPECIAL_20002 }["name"].asString())
    }

    @Test
    fun `two students with one name carry their tactic roles`() {
        val publicId = create()
        save(publicId, saveBody(0, TacticReadDocuments.twoParties)).andExpect { status { isOk() } }

        val students = read(publicId, member(author))["students"]
        val sameName = students.values().filter { it["name"].asString() == TacticTestData.SAME_NAME }
        assertEquals(
            listOf(TacticTestData.SAME_NAME_TANKER to "tanker", TacticTestData.SAME_NAME_DEALER to "dealer"),
            sameName.map { it["id"].asInt() to it["tacticRole"].asString() },
        )
    }

    @Test
    fun `a student without an image key has a null imageUrl, one with a key the asset address`() {
        // As GET /students: mollu.assets.base-url, /images/ with the tests' local store, plus the key.
        val key = "students/icon/10001-0123456789ab.webp"
        dsl
            .update(STUDENTS)
            .set(STUDENTS.IMAGE_KEY, key)
            .where(STUDENTS.ID.eq(TacticTestData.STRIKER_10001))
            .execute()
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }

        val students = read(publicId, member(author))["students"]
        val withKey = students.single { it["id"].asInt() == TacticTestData.STRIKER_10001 }
        assertEquals("/images/$key", withKey["imageUrl"].asString())
        val withoutKey = students.single { it["id"].asInt() == TacticTestData.SPECIAL_20001 }
        assertTrue(withoutKey.has("imageUrl") && withoutKey["imageUrl"].isNull)
    }

    @Test
    fun `a student gone from the source is still named`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }
        dsl
            .update(STUDENTS)
            .set(STUDENTS.SOURCE_MISSING_SINCE, clock.now().atOffset(ZoneOffset.UTC))
            .where(STUDENTS.ID.eq(TacticTestData.SPECIAL_20001))
            .execute()

        val students = read(publicId, member(author))["students"]
        assertEquals(
            listOf(TacticTestData.STRIKER_10001, TacticTestData.SPECIAL_20001),
            students.values().map { it["id"].asInt() },
        )
        assertEquals("학생20001", students[1]["name"].asString())
    }

    @Test
    fun `a tactic without a season tag has a null season`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }

        val read = read(publicId, member(author))
        assertTrue(read.has("season") && read["season"].isNull)
        assertTrue(read["tactic"]["seasonId"].isNull)
        // And a tactic with no parties yet names no one.
        assertEquals(0, read(create(), member(author))["students"].size())
    }

    @Test
    fun `the read screen fixtures save and read back`() {
        for (document in listOf(TacticReadDocuments.twoParties, TacticReadDocuments.longText)) {
            val publicId = create()
            val body =
                saveBody(
                    0,
                    document,
                    title = LONG_TITLE,
                    description = LONG_DESCRIPTION,
                    extra = ""","score":"4006+"""",
                )
            save(publicId, body).andExpect {
                status { isOk() }
            }

            val tactic = read(publicId, member(author))["tactic"]
            assertEquals(json.readTree(document), tactic["document"])
            assertEquals(LONG_TITLE, tactic["title"].asString())
            assertEquals(LONG_DESCRIPTION, tactic["description"].asString())
            assertEquals("4006+", tactic["score"].asString())
            assertFalse(tactic.has("clearTime"))
        }
        assertEquals(TacticLimits.TITLE, LONG_TITLE.codePointCount(0, LONG_TITLE.length))
    }

    @Test
    fun `a party clear time saves and reads back, and a blank one is stored as none`() {
        val publicId = create()
        val parties =
            listOf("0:52.300", " ", "").map { TacticSamples.emptyParty().copy(clearTime = it) }
        save(publicId, saveBody(0, documentJson(TacticSamples.document(parties)))).andExpect { status { isOk() } }

        // An emptied field removes the key, never "" (spec 6.3 "Clear time per party").
        val stored = read(publicId, member(author))["tactic"]["document"]["parties"]
        assertEquals("0:52.300", stored[0]["clearTime"].asString())
        assertFalse(stored[1].has("clearTime"))
        assertFalse(stored[2].has("clearTime"))
    }

    @Test
    fun `the summary follows every save, numbered by the document's parties`() {
        val publicId = create()
        val id = tacticId(publicId)
        val three =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        listOf(
                            TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_10001),
                            TacticSamples.member(Slot.STRIKER2, TacticTestData.STRIKER_9001),
                        ),
                    ),
                    TacticSamples.emptyParty(),
                    TacticSamples.party(
                        listOf(
                            TacticSamples.member(Slot.STRIKER1, TacticTestData.SAME_NAME_TANKER),
                            TacticSamples.member(Slot.SPECIAL1, TacticTestData.SPECIAL_20001, assist = true),
                        ),
                        steps = emptyList(),
                    ),
                ),
            )
        save(publicId, saveBody(0, documentJson(three))).andExpect { status { isOk() } }
        TacticSummaryOracle.assertSummaryMatchesDocument(dsl, id)
        assertEquals(
            listOf(PartyRow(1, "9001-10001"), PartyRow(3, "10002-20001")),
            TacticSummaryOracle.stored(dsl, id).first,
        )

        val one =
            TacticSamples.document(
                listOf(TacticSamples.party(listOf(TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_9001)))),
            )
        save(publicId, saveBody(1, documentJson(one))).andExpect { status { isOk() } }
        TacticSummaryOracle.assertSummaryMatchesDocument(dsl, id)
        val (parties, members) = TacticSummaryOracle.stored(dsl, id)
        assertEquals(listOf(PartyRow(1, "9001")), parties)
        assertEquals(1, members.size)
    }

    @Test
    fun `a 퇴각 block saves with a member as its target and is refused with another student`() {
        val publicId = create()

        fun withRetreat(studentId: Int) =
            documentJson(
                TacticSamples.document(
                    listOf(
                        TacticSamples.party(
                            steps =
                                listOf(
                                    TacticSamples.card(
                                        "s1",
                                        blocks =
                                            listOf(
                                                TacticSamples.gimmick(
                                                    "b1",
                                                    TacticTestData.RETREAT_GIMMICK,
                                                    Target.Student(studentId),
                                                ),
                                            ),
                                    ),
                                ),
                        ),
                    ),
                ),
            )

        assertEquals(
            listOf("gimmickTargetNotMember" to "/tactic/document/parties/0/steps/0/blocks/0/target/studentId"),
            refused(publicId, saveBody(0, withRetreat(TacticTestData.STRIKER_9001))).errors,
        )
        save(publicId, saveBody(0, withRetreat(TacticTestData.SPECIAL_20001))).andExpect { status { isOk() } }
        val read = read(publicId, member(author))
        assertEquals(
            """{"kind":"student","studentId":${TacticTestData.SPECIAL_20001}}""",
            read["tactic"]["document"]["parties"][0]["steps"][0]["blocks"][0]["target"].toString(),
        )
        assertEquals(true, read["gimmicks"][0]["studentTarget"].booleanValue())
    }

    @Test
    fun `an empty title with a boss key holding U+0000 is refused, not looked up for the temporary title`() {
        val publicId = create()
        val nul = saveBody(0, title = "").replace("\"alpha\"", "\"al\\u0000pha\"")
        // The example's boss gimmick is refused as well: it is not of this boss.
        assertEquals("invalidText" to "/tactic/bossKey", refused(publicId, nul).errors.first())
    }

    @Test
    fun `the HTTP body goes through the strict mapper and every refusal names its reason and place`() {
        val publicId = create()
        val member0 = "/tactic/document/parties/0/members/0"

        refused(publicId, saveBody(0, example(FIRST_STUDENT, "\"studentId\": 10001.5, \"assist\": false")))
            .assertOne("invalidValue", "$member0/studentId")
        refused(publicId, saveBody(0, example(FIRST_STUDENT, "\"studentId\": \"10001\", \"assist\": false")))
            .assertOne("invalidValue", "$member0/studentId")
        refused(publicId, saveBody(0, example(FIRST_STUDENT, "\"studentId\": 99999999999, \"assist\": false")))
            .assertOne("invalidValue", "$member0/studentId")
        refused(publicId, saveBody(0, example("\"slot\": \"striker1\"", "\"slot\": 0")))
            .assertOne("invalidValue", "$member0/slot")
        refused(
            publicId,
            saveBody(0, example(FIRST_STUDENT, "\"studentId\": 10001, \"studentId\": 10001, \"assist\": false")),
        ).assertOne("duplicateProperty", member0)
        refused(publicId, saveBody(0, extra = ",\"extra\":1")).assertOne("unknownProperty", "/tactic/extra")
        refused(
            publicId,
            saveBody(0, example("{ \"type\": \"ex\", \"id\": \"b1\"", "{ \"type\": \"foo\", \"id\": \"b1\"")),
        ).assertOne("unknownKind", "/tactic/document/parties/0/steps/0/blocks/0")
        refused(publicId, saveBody(0, example("\"schemaVersion\": 2", "\"schemaVersion\": 1")))
            .assertOne("unsupportedSchemaVersion", "/tactic/document/schemaVersion")
        refused(publicId, saveBody(0, example("\"value\": 6.5 }", "\"value\": 1e40 }")))
            .assertOne("numberOutOfRange", "/tactic/document/parties/0/steps/0/timing/value")
        refused(publicId, saveBody(0, example("\"value\": 6.5 }", "\"value\": 11.001 }")))
            .assertOne("numberOutOfRange", "/tactic/document/parties/0/steps/0/timing/value")
        // Score and clear time are text since 2026-12-03: an old number is refused, as an unknown 원작자 is.
        refused(publicId, saveBody(0, extra = ",\"score\":4006")).assertOne("invalidValue", "/tactic/score")
        refused(publicId, saveBody(0, extra = ",\"clearTimeMs\":185250"))
            .assertOne("unknownProperty", "/tactic/clearTimeMs")
        // The cover clear time moved into the parties (spec 6.3 "Clear time per party").
        refused(publicId, saveBody(0, extra = ",\"clearTime\":\"03:05.250\""))
            .assertOne("unknownProperty", "/tactic/clearTime")
        refused(publicId, saveBody(0, extra = ",\"originalAuthor\":\"원작선생\""))
            .assertOne("unknownProperty", "/tactic/originalAuthor")
        // The starting HP of version 1 does not read any more.
        val oldHp = example("\"bars\": 111, \"man\": 1000", "\"value\": 1000, \"unit\": \"man\"")
        refused(publicId, saveBody(0, oldHp)).assertOne("unknownProperty", "/tactic/document/parties/0/startHp/value")
        refused(publicId, saveBody(0, example(FIRST_STUDENT, "$FIRST_STUDENT, \"perfect\": 1")))
            .assertOne("invalidValue", "/tactic/document/parties/0/members/0/perfect")
        refused(publicId, saveBody(0).dropLast(3)).assertOne("malformedJson", null)
        refused(publicId, "").assertOne("malformedJson", "")

        // A body over 1 MiB stops at the parser's limit.
        refused(publicId, saveBody(0, description = "a".repeat(TacticJson.MAX_REQUEST_LENGTH)))
            .assertOne("tooLarge", null)
        // A document over 256 KiB in the shape jsonb gives back, in a body under 1 MiB.
        val large = largeDocument()
        assertTrue(saveBody(0, large).length < TacticJson.MAX_REQUEST_LENGTH)
        val tooLarge = refused(publicId, saveBody(0, large))
        assertTrue(("tooLarge" to "/tactic/document") in tooLarge.errors, tooLarge.errors.toString())

        // Nothing was saved.
        edit(publicId).let { assertEquals(0, it["revision"].asLong()) }
    }

    @Test
    fun `error answers are problem+json in the shape of the other APIs`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }

        val rejected = refused(publicId, saveBody(1, example("\"schemaVersion\": 2", "\"schemaVersion\": 1")))
        val notFound =
            mockMvc
                .get("/api/v1/tactics/AAAAAAAAAAAAAAAAAAAAAA") { with(member(author)) }
                .andExpect { problem(404, "tacticNotFound") }
                .andReturn()
                .response
        val conflict =
            save(publicId, saveBody(0))
                .andExpect {
                    problem(409, "revisionConflict")
                    jsonPath("$.currentRevision") { value(1) }
                }.andReturn()
                .response
        for ((status, response) in listOf(400 to rejected.response, 404 to notFound, 409 to conflict)) {
            assertEquals(MediaType.APPLICATION_PROBLEM_JSON_VALUE, response.contentType, "$status")
            val problem = body(response)
            assertEquals(status, problem["status"].asInt())
            assertNotNull(problem["title"]?.asString(), "$status")
            assertNotNull(problem["detail"]?.asString(), "$status")
            assertFalse(problem.has("type"), "$status")
            assertFalse(problem.has("instance"), "$status")
        }
        assertEquals("Bad Request", body(rejected.response)["title"].asString())
        assertFalse(body(notFound).has("errors"))
        // A public ID of another form is not found either, without a query.
        mockMvc.get("/api/v1/tactics/short") { with(member(author)) }.andExpect { problem(404, "tacticNotFound") }
    }

    @Test
    fun `times have the shape of the account API and are the clock's`() {
        val at = freezeClock()
        val joined = insertMember("tactic-api-times", at = at)
        val publicId = create(member(joined))

        val saved =
            body(
                save(publicId, saveBody(0), member(joined)).andExpect { status { isOk() } }.andReturn().response,
            )
        assertEquals(at, Instant.parse(saved["updatedAt"].asString()))
        val drafted =
            body(
                draft(publicId, """{"revision":1,"draft":{"title":"덜 쓴 제목"}}""", member(joined))
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            )
        assertEquals(at, Instant.parse(drafted["draftSavedAt"].asString()))

        val read = read(publicId, member(joined))
        assertEquals(at, Instant.parse(read["createdAt"].asString()))
        assertEquals(at, Instant.parse(read["updatedAt"].asString()))
        assertEquals(at, Instant.parse(edit(publicId, member(joined))["draftSavedAt"].asString()))

        // The strict mapper writes an Instant as Boot's mapper writes the member's join time.
        val me =
            body(
                mockMvc
                    .get("/api/v1/me") { with(member(joined)) }
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            )
        assertEquals(me["joinedAt"].asString(), read["createdAt"].asString())
    }

    @Test
    fun `the answers write their own nulls and leave out the document's`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }

        val tactic = read(publicId, member(author))["tactic"]
        for (name in listOf("videoUrl", "seasonId", "score")) {
            assertTrue(tactic.has(name) && tactic[name].isNull, name)
        }
        assertEquals(emptyList(), nullsIn(tactic["document"], "/document"))
        assertTrue(edit(publicId).let { it.has("draft") && it["draft"].isNull })
    }

    @Test
    fun `a stored document that no longer reads back fails the read instead of losing parts, and still deletes`() {
        val publicId = create()
        dsl.execute(
            "update tactics set document = ?::jsonb where public_id = ?",
            """{"schemaVersion":2,"parties":[{"members":[],"startSkills":[],"steps":[{"kind":"page","id":"s1"}]}]}""",
            publicId,
        )

        // MockMvc hands out what the servlet container would answer with a 500.
        val error = assertFails { mockMvc.get("/api/v1/tactics/$publicId") { with(member(author)) } }
        val unreadable = generateSequence(error) { it.cause }.filterIsInstance<UnreadableStoredJsonException>().single()
        assertEquals(InvalidTypeIdException::class.java, unreadable.kind, error.toString())
        assertEquals("parties[0].steps[0]", unreadable.path, error.toString())
        assertNull(unreadable.cause)

        mockMvc
            .delete("/api/v1/tactics/$publicId") {
                with(member(author))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
        assertEquals(0, dsl.fetchCount(TACTICS))
    }

    // ---- revisions and drafts ----

    @Test
    fun `an old revision is a conflict, and a draft save raises the revision too`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { jsonPath("$.revision") { value(1) } }
        save(publicId, saveBody(0)).andExpect {
            problem(409, "revisionConflict")
            jsonPath("$.currentRevision") { value(1) }
        }

        draft(publicId, """{"revision":1,"draft":{"title":"x"}}""").andExpect {
            status { isOk() }
            jsonPath("$.revision") { value(2) }
        }
        draft(publicId, """{"revision":1,"draft":{"title":"y"}}""").andExpect {
            problem(409, "revisionConflict")
            jsonPath("$.currentRevision") { value(2) }
        }
        // The revision the screen had before its own draft save.
        save(publicId, saveBody(1)).andExpect {
            problem(409, "revisionConflict")
            jsonPath("$.currentRevision") { value(2) }
        }
        save(publicId, saveBody(2)).andExpect { jsonPath("$.revision") { value(3) } }
    }

    @Test
    fun `a tactic stored without 시작 체력 reads and takes drafts, and only a save asks for it (Q17)`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }
        val without = example(""""startHp": { "bars": 111, "man": 1000 },""", "")
        dsl
            .update(TACTICS)
            .set(TACTICS.DOCUMENT, JSON.valueOf(without))
            .where(TACTICS.PUBLIC_ID.eq(publicId))
            .execute()

        assertFalse(read(publicId, member(author)).toString().contains("startHp"))
        assertFalse(edit(publicId).toString().contains("startHp"))
        draft(publicId, """{"revision":1,"draft":{"tactic":{"document":$without}}}""").andExpect {
            status { isOk() }
        }
        refused(publicId, saveBody(2, without))
            .assertOne("startHpRequired", "/tactic/document/parties/0/startHp")
    }

    @Test
    fun `a half-filled draft is kept for the editor only, and a save empties it`() {
        val publicId = create()
        val partial = """{"tactic":{"document":{"parties":[{"members":[{"slot":"striker9"}]}]}},"extra":[1,"a"]}"""

        draft(publicId, """{"revision":0,"draft":$partial}""").andExpect {
            status { isOk() }
            jsonPath("$.revision") { value(1) }
        }
        val read = read(publicId, member(author))
        assertFalse(read.has("draft"))
        assertFalse(read.toString().contains("striker9"))
        val edit = edit(publicId)
        assertEquals(json.readTree(partial), edit["draft"])
        assertEquals(1, edit["revision"].asLong())
        assertFalse(edit["draftSavedAt"].isNull)

        save(publicId, saveBody(1)).andExpect { status { isOk() } }
        val saved = edit(publicId)
        assertTrue(saved["draft"].isNull)
        assertTrue(saved["draftSavedAt"].isNull)
        assertEquals(0, dsl.fetchCount(TACTICS, TACTICS.DRAFT.isNotNull))
    }

    @Test
    fun `a draft that is not an object, holds forbidden text or a number that would not read back is refused`() {
        val publicId = create()

        fun refusedDraft(draft: String) =
            refused(publicId, """{"revision":0,"draft":$draft}""", "/draft", code = "draftRejected")

        refusedDraft("[1,2]").assertOne("invalidValue", "/draft")
        refusedDraft("null").assertOne("invalidValue", "/draft")
        refusedDraft("""{"x":"\u0000"}""").assertOne("invalidText", "/draft/x")
        refusedDraft("""{"x":1e40}""").assertOne("numberOutOfRange", "/draft/x")
        refusedDraft("""{"x":1e400}""").assertOne("numberOutOfRange", "/draft/x")
        // The reading stage of a draft request is a refused draft as well.
        refused(publicId, """{"revision":0,"draft":{},"extra":1}""", "/draft", code = "draftRejected")
            .assertOne("unknownProperty", "/extra")
        refused(publicId, """{"revision":0,"draft":{"a":1,"a":2}}""", "/draft", code = "draftRejected")
            .assertOne("duplicateProperty", "/draft")
        assertEquals(0, edit(publicId)["revision"].asLong())
    }

    // ---- the draft discard (spec 8, 2026-12-06) ----

    @Test
    fun `the author discards the draft - both columns empty and the revision raised, the content untouched`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }
        val before = edit(publicId)
        val updatedAt = dsl.fetchValue(TACTICS.UPDATED_AT, TACTICS.PUBLIC_ID.eq(publicId))
        draft(publicId, """{"revision":1,"draft":{"title":"덜 쓴 제목"}}""").andExpect { status { isOk() } }

        discard(publicId, "2").andExpect {
            status { isOk() }
            jsonPath("$.revision") { value(3) }
        }
        val after = edit(publicId)
        assertEquals(3, after["revision"].asLong())
        assertTrue(after["draft"].isNull)
        assertTrue(after["draftSavedAt"].isNull)
        assertEquals(before["tactic"], after["tactic"])
        assertEquals(updatedAt, dsl.fetchValue(TACTICS.UPDATED_AT, TACTICS.PUBLIC_ID.eq(publicId)))
        assertEquals(0, dsl.fetchCount(TACTICS, TACTICS.DRAFT_SAVED_AT.isNotNull))
        // The next draft save goes on from the discard's revision.
        draft(publicId, """{"revision":3,"draft":{}}""").andExpect { jsonPath("$.revision") { value(4) } }
    }

    @Test
    fun `a discard with no draft changes nothing and answers the current revision`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }

        discard(publicId, "1").andExpect {
            status { isOk() }
            jsonPath("$.revision") { value(1) }
        }
        // Twice in a row: the second finds no draft either.
        discard(publicId, "1").andExpect { jsonPath("$.revision") { value(1) } }
        assertEquals(1L, dsl.fetchValue(TACTICS.REVISION, TACTICS.PUBLIC_ID.eq(publicId)))
    }

    @Test
    fun `a discard with an old revision is a conflict, with a draft and without one`() {
        val publicId = create()
        draft(publicId, """{"revision":0,"draft":{"title":"x"}}""").andExpect { status { isOk() } }

        discard(publicId, "0").andExpect {
            problem(409, "revisionConflict")
            jsonPath("$.currentRevision") { value(1) }
        }
        assertFalse(edit(publicId)["draft"].isNull)

        discard(publicId, "1").andExpect { jsonPath("$.revision") { value(2) } }
        // No draft now, and still the revision is compared.
        discard(publicId, "1").andExpect {
            problem(409, "revisionConflict")
            jsonPath("$.currentRevision") { value(2) }
        }
        discard(publicId, "3").andExpect { problem(409, "revisionConflict") }
        assertEquals(2L, dsl.fetchValue(TACTICS.REVISION, TACTICS.PUBLIC_ID.eq(publicId)))
    }

    @Test
    fun `a discard without a readable revision is refused`() {
        val publicId = create()
        draft(publicId, """{"revision":0,"draft":{"title":"x"}}""").andExpect { status { isOk() } }

        for (revision in listOf(null, "", "-1", "1.0", "x", "+1", "99999999999999999999")) {
            discard(publicId, revision).andExpect {
                problem(400, "tacticRejected")
                jsonPath("$.errors[0].reason") { value("invalidValue") }
                jsonPath("$.errors[0].path") { value("/revision") }
            }
        }
        assertFalse(edit(publicId)["draft"].isNull)
        assertEquals(1L, dsl.fetchValue(TACTICS.REVISION, TACTICS.PUBLIC_ID.eq(publicId)))
    }

    @Test
    fun `a discard is the author's - another member gets 404 or 403, a guest 401, a missing tactic 404`() {
        val publicId = create()
        draft(publicId, """{"revision":0,"draft":{"title":"x"}}""").andExpect { status { isOk() } }

        discard(publicId, "1", member(other)).andExpect { problem(404, "tacticNotFound") }
        setVisibility(publicId, Visibility.LINK)
        discard(publicId, "1", member(other)).andExpect { problem(403, "notAuthor") }
        mockMvc
            .delete("/api/v1/tactics/$publicId/draft?revision=1") { with(mockMvc.withCsrf()) }
            .andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .delete("/api/v1/tactics/$publicId/draft?revision=1") { with(member(author)) }
            .andExpect { problem(403, SecurityProblems.CSRF) }
        discard("AAAAAAAAAAAAAAAAAAAAAA", "0").andExpect { problem(404, "tacticNotFound") }
        discard("x", "0").andExpect { problem(404, "tacticNotFound") }

        assertFalse(edit(publicId)["draft"].isNull)
        assertEquals(1L, dsl.fetchValue(TACTICS.REVISION, TACTICS.PUBLIC_ID.eq(publicId)))
        // The author discards a hidden tactic's draft too.
        hide(publicId)
        discard(publicId, "1").andExpect { jsonPath("$.revision") { value(2) } }
    }

    // ---- who may write ----

    @Test
    fun `another member gets 404 for a tactic it cannot read and 403 for one it can`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }

        fun others(expected: Int) {
            val code = if (expected == 404) "tacticNotFound" else "notAuthor"
            save(publicId, saveBody(1), member(other)).andExpect { problem(expected, code) }
            draft(publicId, """{"revision":1,"draft":{}}""", member(other)).andExpect { problem(expected, code) }
            mockMvc.get("/api/v1/tactics/$publicId/edit") { with(member(other)) }.andExpect { problem(expected, code) }
            mockMvc
                .delete("/api/v1/tactics/$publicId") {
                    with(member(other))
                    with(mockMvc.withCsrf())
                }.andExpect { problem(expected, code) }
        }

        others(404)
        mockMvc.get("/api/v1/tactics/$publicId") { with(member(other)) }.andExpect { problem(404, "tacticNotFound") }

        setVisibility(publicId, Visibility.LINK)
        mockMvc.get("/api/v1/tactics/$publicId") { with(member(other)) }.andExpect { status { isOk() } }
        others(403)

        // A hidden tactic another member cannot read does not show by a 403.
        hide(publicId)
        save(publicId, saveBody(1), member(other)).andExpect { problem(404, "tacticNotFound") }
        assertEquals(1L, dsl.fetchValue(TACTICS.REVISION, TACTICS.PUBLIC_ID.eq(publicId)))
    }

    @Test
    fun `the author saves and deletes a hidden tactic`() {
        val publicId = create()
        hide(publicId)

        save(publicId, saveBody(0)).andExpect { status { isOk() } }
        val edit = edit(publicId)
        assertTrue(edit["hidden"].asBoolean())
        assertTrue(read(publicId, member(author))["hidden"].asBoolean())

        mockMvc
            .delete("/api/v1/tactics/$publicId") {
                with(member(author))
                with(mockMvc.withCsrf())
            }.andExpect { status { isNoContent() } }
    }

    @Test
    fun `a deleted tactic is gone with its summary`() {
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }
        assertEquals(1, dsl.fetchCount(TACTIC_PARTIES))

        mockMvc
            .delete("/api/v1/tactics/$publicId") {
                with(member(author))
                with(mockMvc.withCsrf())
            }.andExpect {
                status { isNoContent() }
                content { string("") }
            }
        mockMvc.get("/api/v1/tactics/$publicId") { with(member(author)) }.andExpect { problem(404, "tacticNotFound") }
        assertEquals(0, dsl.fetchCount(TACTIC_PARTIES))
    }

    // ---- the composition rules, the new timings and the publish condition ----

    @Test
    fun `a save that breaks a composition rule is refused, a draft of it is kept`() {
        // Plan step 8, section 3.5 (test 4): refused whatever the visibility, never for a draft.
        val publicId = create()
        val document =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        listOf(
                            TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_10001, assist = true),
                            TacticSamples.member(Slot.SPECIAL1, TacticTestData.SPECIAL_20001, assist = true),
                        ),
                    ),
                    TacticSamples.party(
                        listOf(
                            TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_9001),
                            TacticSamples.member(Slot.SPECIAL1, TacticTestData.SPECIAL_20001),
                        ),
                        startSkills = List(6) { TacticTestData.STRIKER_9001 },
                        steps = emptyList(),
                    ),
                ),
            )

        val refusal = refused(publicId, saveBody(0, documentJson(document)))
        assertEquals(
            setOf(
                "multipleAssists" to "/tactic/document/parties/0/members/1/assist",
                "tooManyStartSkills" to "/tactic/document/parties/1/startSkills",
            ) + (1..5).map { "duplicateStartSkill" to "/tactic/document/parties/1/startSkills/$it" },
            refusal.errors.toSet(),
        )
        assertEquals(0, dsl.fetchCount(TACTIC_PARTIES))
        assertEquals(0, edit(publicId)["revision"].asLong())

        // The draft is the screen's to shape: the rules wait for the save.
        draft(publicId, """{"revision":0,"draft":${documentJson(document)}}""").andExpect { status { isOk() } }
        assertEquals(1, edit(publicId)["revision"].asLong())
    }

    @Test
    fun `a spec value past its game range is refused on save, a draft of it is kept`() {
        // Plan step 9, section 3.1 (test 7): saving refuses, the draft does not look.
        val publicId = create()
        val document =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        listOf(
                            TacticSamples.member(
                                Slot.STRIKER1,
                                TacticTestData.STRIKER_10001,
                                spec = TacticSamples.spec(star = 6, equipmentTiers = listOf(1, 1, 1, 1)),
                            ),
                        ),
                    ),
                ),
            )

        val refusal = refused(publicId, saveBody(0, documentJson(document)))
        val spec = "/tactic/document/parties/0/members/0/spec"
        assertEquals(
            setOf("numberOutOfRange" to "$spec/star", "tooMany" to "$spec/equipmentTiers"),
            refusal.errors.toSet(),
        )
        assertEquals(0, edit(publicId)["revision"].asLong())

        draft(publicId, """{"revision":0,"draft":${documentJson(document)}}""").andExpect { status { isOk() } }
        assertEquals(1, edit(publicId)["revision"].asLong())
    }

    @Test
    fun `a full spec with the potential levels saves and reads back, and the old stats is refused`() {
        // Plan step 9, section 3.2 (test 7).
        val publicId = create()
        val spec =
            TacticSamples.spec(
                star = 5,
                weaponStar = 4,
                weaponLevel = 60,
                skills = SkillLevels(5, 10, 10, 10),
                equipmentTiers = listOf(10, 9, 8),
                uniqueItemTier = 2,
                bondRank = 100,
                potential = Potential(25, 0, 12),
            )
        val document =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(
                        listOf(TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_10001, spec = spec)),
                    ),
                ),
            )
        save(publicId, saveBody(0, documentJson(document))).andExpect { status { isOk() } }

        val member = read(publicId, member(author))["tactic"]["document"]["parties"][0]["members"][0]
        assertEquals(json.readTree("""{"maxHp":25,"attack":0,"healing":12}"""), member["spec"]["potential"])
        assertEquals(json.readTree(documentJson(document)), read(publicId, member(author))["tactic"]["document"])

        val withStats = documentJson(document).replace("\"potential\":", "\"stats\":")
        check("\"stats\"" in withStats)
        refused(publicId, saveBody(1, withStats)).assertOne(
            "unknownProperty",
            "/tactic/document/parties/0/members/0/spec/stats",
        )
    }

    @Test
    fun `an assist that is another party's own student saves`() {
        val publicId = create()
        val document =
            TacticSamples.document(
                listOf(
                    TacticSamples.party(),
                    TacticSamples.party(
                        listOf(
                            TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_9001),
                            TacticSamples.member(Slot.SPECIAL1, TacticTestData.SPECIAL_20001, assist = true),
                        ),
                        steps = emptyList(),
                    ),
                ),
            )
        val saved = body(save(publicId, saveBody(0, documentJson(document))).andReturn().response)
        assertEquals(1, saved["revision"].asLong())
    }

    @Test
    fun `the timings auto and immediate save and read back`() {
        // Plan step 8, section 3.7 (test 5).
        val publicId = create()
        val withTimings =
            example("\"timing\": { \"type\": \"none\" }", "\"timing\": { \"type\": \"immediate\" }")
                .replaceFirst(
                    "\"timing\": { \"type\": \"cost\", \"value\": 6.5 }",
                    "\"timing\": { \"type\": \"auto\" }",
                )
        check(withTimings != TacticExample.json && "\"auto\"" in withTimings)
        save(publicId, saveBody(0, withTimings)).andExpect { status { isOk() } }

        val steps = read(publicId, member(author))["tactic"]["document"]["parties"][0]["steps"]
        assertEquals(json.readTree("""{"type":"auto"}"""), steps[0]["timing"])
        assertEquals(json.readTree("""{"type":"immediate"}"""), steps[3]["timing"])
        assertEquals(json.readTree(withTimings), read(publicId, member(author))["tactic"]["document"])

        refused(publicId, saveBody(1, example("\"type\": \"none\"", "\"type\": \"soon\""))).assertOne(
            "unknownKind",
            "/tactic/document/parties/0/steps/3/timing",
        )
    }

    @Test
    fun `a level saves and reads back, and one past the range is refused`() {
        val publicId = create()

        fun withLevel(level: Int) =
            documentJson(
                TacticSamples.document(
                    listOf(
                        TacticSamples.party(
                            listOf(
                                TacticSamples.member(
                                    Slot.STRIKER1,
                                    TacticTestData.STRIKER_10001,
                                    spec = TacticSamples.spec(level = level),
                                ),
                            ),
                        ),
                    ),
                ),
            )
        save(publicId, saveBody(0, withLevel(90))).andExpect { status { isOk() } }
        val member = read(publicId, member(author))["tactic"]["document"]["parties"][0]["members"][0]
        assertEquals(90, member["spec"]["level"].intValue())

        refused(publicId, saveBody(1, withLevel(91))).assertOne(
            "numberOutOfRange",
            "/tactic/document/parties/0/members/0/spec/level",
        )
        refused(publicId, saveBody(1, withLevel(0))).assertOne(
            "numberOutOfRange",
            "/tactic/document/parties/0/members/0/spec/level",
        )
    }

    @Test
    fun `a unique item tier for a student without a unique item is refused on save but not in a draft`() {
        val publicId = create()
        val document =
            documentJson(
                TacticSamples.document(
                    listOf(
                        TacticSamples.party(
                            listOf(
                                TacticSamples.member(Slot.STRIKER1, TacticTestData.STRIKER_10001),
                                TacticSamples.member(
                                    Slot.SPECIAL1,
                                    TacticTestData.SPECIAL_20001,
                                    spec = TacticSamples.spec(uniqueItemTier = 2),
                                ),
                            ),
                        ),
                    ),
                ),
            )
        refused(publicId, saveBody(0, document)).assertOne(
            "noUniqueItem",
            "/tactic/document/parties/0/members/1/spec/uniqueItemTier",
        )
        draft(publicId, """{"revision":0,"draft":$document}""").andExpect { status { isOk() } }
    }

    @Test
    fun `the two forms of one student count as one on save`() {
        TacticTestData.insertForms(dsl)
        val publicId = create()

        fun parties(vararg members: List<Int>) =
            documentJson(
                TacticSamples.document(
                    members.map { ids ->
                        TacticSamples.party(
                            ids.mapIndexed { i, id -> TacticSamples.member(Slot.entries[i], id) },
                            startSkills = emptyList(),
                            steps = emptyList(),
                        )
                    },
                ),
            )
        refused(
            publicId,
            saveBody(0, parties(listOf(TacticTestData.FORM_TANKER, TacticTestData.FORM_DEALER))),
        ).assertOne("studentTwiceInParty", "/tactic/document/parties/0/members/1/studentId")
        refused(
            publicId,
            saveBody(0, parties(listOf(TacticTestData.FORM_TANKER), listOf(TacticTestData.FORM_DEALER))),
        ).assertOne("studentInTwoParties", "/tactic/document/parties/1/members/0/studentId")
        save(
            publicId,
            saveBody(0, parties(listOf(TacticTestData.FORM_TANKER), listOf(TacticTestData.STRIKER_10001))),
        ).andExpect { status { isOk() } }
    }

    @Test
    fun `the read answer carries a student's form number and null without one`() {
        // Plan step 8, section 3.6 (test 6).
        dsl
            .update(STUDENTS)
            .set(STUDENTS.FORM_NO, 1.toShort())
            .where(STUDENTS.ID.eq(TacticTestData.STRIKER_10001))
            .execute()
        val publicId = create()
        save(publicId, saveBody(0)).andExpect { status { isOk() } }

        val students = read(publicId, member(author))["students"].values().associateBy { it["id"].asInt() }
        assertEquals(1, students.getValue(TacticTestData.STRIKER_10001)["formNo"].intValue())
        val none = students.getValue(TacticTestData.SPECIAL_20001)
        assertTrue(none.has("formNo") && none["formNo"].isNull, none.toString())
    }

    @Test
    fun `a tactic shared by link or in public keeps a title - an emptied one gets the temporary name`() {
        for (visibility in listOf(Visibility.LINK, Visibility.PUBLIC)) {
            val publicId = create()
            setVisibility(publicId, visibility)

            save(publicId, saveBody(0, title = "")).andExpect {
                status { isOk() }
                jsonPath("$.title") { value("보스 alpha 택틱") }
            }
            assertEquals("보스 alpha 택틱", read(publicId, member(author))["tactic"]["title"].asString())
            assertEquals(
                visibility.code,
                dsl
                    .select(
                        TACTICS.VISIBILITY,
                    ).from(TACTICS)
                    .where(TACTICS.PUBLIC_ID.eq(publicId))
                    .fetchSingle()
                    .value1(),
            )
        }
    }

    @Test
    fun `a save keeps a written title and names an emptied one after its boss`() {
        val publicId = create()
        var revision = 0L

        fun savedTitle(request: (Long) -> String): String {
            val answer =
                body(
                    save(publicId, request(revision))
                        .andExpect { status { isOk() } }
                        .andReturn()
                        .response,
                )
            revision = answer["revision"].asLong()
            val stored = edit(publicId)["tactic"]["title"].asString()
            assertEquals(stored, answer["title"].asString(), "the answer's title is the stored one")
            return stored
        }

        assertEquals("보스 alpha 택틱", savedTitle { saveBody(it, title = "") })
        assertEquals("보스 alpha 택틱", savedTitle { saveBody(it, title = " 　\t ") })
        val empty = """{"schemaVersion":2,"parties":[]}"""
        // A written title is kept as written, spaces around it included.
        assertEquals("  비나 공략 ", savedTitle { saveBody(it, title = "  비나 공략 ") })
        // The boss changed in the same save: the name is the new boss's.
        assertEquals(
            "보스 bravo 택틱",
            savedTitle {
                saveBody(it, document = empty, title = "")
                    .replace("\"alpha\"", "\"bravo\"")
                    .replace("\"outdoor\"", "\"indoor\"")
                    .replace("\"heavy\"", "\"light\"")
            },
        )
        // An unknown boss leaves the title empty and is refused for the boss only.
        refused(publicId, saveBody(revision, document = empty, title = "").replace("\"alpha\"", "\"zulu\""))
            .assertOne("unknownBoss", "/tactic/bossKey")
        assertEquals("보스 bravo 택틱", edit(publicId)["tactic"]["title"].asString())
    }

    @Test
    fun `a boss change renames the old boss's temporary name and keeps any other title`() {
        val empty = """{"schemaVersion":2,"parties":[]}"""

        fun toBravo(body: String) =
            body
                .replace("\"alpha\"", "\"bravo\"")
                .replace("\"outdoor\"", "\"indoor\"")
                .replace("\"heavy\"", "\"light\"")

        /** A new tactic of boss alpha saved once with [title], then [second] as the next save. */
        fun titleAfter(
            title: String,
            second: (Long) -> String,
        ): String {
            val publicId = create()
            save(publicId, saveBody(0, document = empty, title = title)).andExpect { status { isOk() } }
            val answer =
                body(
                    save(publicId, second(1))
                        .andExpect { status { isOk() } }
                        .andReturn()
                        .response,
                )
            val stored = edit(publicId)["tactic"]["title"].asString()
            assertEquals(stored, answer["title"].asString(), "the answer's title is the stored one")
            return stored
        }

        // The old boss's temporary name, as create gave it, becomes the new boss's.
        assertEquals("보스 bravo 택틱", titleAfter("보스 alpha 택틱") { toBravo(saveBody(it, empty, "보스 alpha 택틱")) })
        // The author's own titles stay, one that holds the old name inside a longer text too, and
        // one that differs only by spaces around it: the compare is on the title as sent.
        for (own in listOf("내 공략", "보스 alpha 택틱 4006+", "내 보스 alpha 택틱", " 보스 alpha 택틱")) {
            assertEquals(own, titleAfter(own) { toBravo(saveBody(it, empty, own)) }, own)
        }
        // Emptied in the same save that changes the boss: the new boss's name.
        assertEquals("보스 bravo 택틱", titleAfter("보스 alpha 택틱") { toBravo(saveBody(it, empty, "")) })
        // The same boss: the temporary name is a title like any other.
        assertEquals("보스 alpha 택틱", titleAfter("보스 alpha 택틱") { saveBody(it, empty, "보스 alpha 택틱") })
    }

    @Test
    fun `a draft keeps an empty title as sent - only a save fills it`() {
        val publicId = create()
        draft(publicId, """{"revision":0,"draft":{"tactic":{"title":""}}}""").andExpect { status { isOk() } }

        val edit = edit(publicId)
        assertEquals("", edit["draft"]["tactic"]["title"].asString())
        assertEquals("보스 alpha 택틱", edit["tactic"]["title"].asString())
    }

    @Test
    fun `reading as a visitor makes no session`() {
        val publicId = create()
        setVisibility(publicId, Visibility.PUBLIC)
        val before = sessionRows()

        mockMvc.get("/api/v1/tactics/$publicId").andExpect {
            status { isOk() }
            jsonPath("$.mine") { value(false) }
        }
        mockMvc.get("/api/v1/tactics/AAAAAAAAAAAAAAAAAAAAAA").andExpect { problem(404, "tacticNotFound") }
        assertEquals(before, sessionRows())
    }

    // ---- helpers ----

    private fun member(id: Long): RequestPostProcessor = user(id.toString()).roles(SecurityConfig.MEMBER)

    private fun body(response: MockHttpServletResponse): JsonNode =
        json.readTree(response.getContentAsString(Charsets.UTF_8))

    private fun errors(response: MockHttpServletResponse): List<Pair<String, String>> =
        body(response)["errors"].values().map { it["reason"].asString() to it["path"].asString() }

    /** Freezes the clock an hour away from the real time, so that a time from Instant.now() shows. */
    private fun freezeClock(): Instant {
        clock.freeze()
        clock.offset = Duration.ofHours(-1)
        return clock.now()
    }

    private fun create(who: RequestPostProcessor = member(author)): String {
        val response =
            mockMvc
                .post("/api/v1/tactics") {
                    with(who)
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = CREATE_BODY
                }.andExpect { status { isCreated() } }
                .andReturn()
                .response
        return body(response)["publicId"].asString()
    }

    private fun tacticId(publicId: String): Long = dsl.fetchValue(TACTICS.ID, TACTICS.PUBLIC_ID.eq(publicId))!!

    private fun read(
        publicId: String,
        who: RequestPostProcessor,
    ): JsonNode =
        body(
            mockMvc
                .get("/api/v1/tactics/$publicId") { with(who) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response,
        )

    private fun edit(
        publicId: String,
        who: RequestPostProcessor = member(author),
    ): JsonNode =
        body(
            mockMvc
                .get("/api/v1/tactics/$publicId/edit") { with(who) }
                .andExpect { status { isOk() } }
                .andReturn()
                .response,
        )

    private fun save(
        publicId: String,
        body: String,
        who: RequestPostProcessor = member(author),
    ): ResultActionsDsl =
        mockMvc.put("/api/v1/tactics/$publicId") {
            with(who)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }

    private fun draft(
        publicId: String,
        body: String,
        who: RequestPostProcessor = member(author),
    ): ResultActionsDsl =
        mockMvc.put("/api/v1/tactics/$publicId/draft") {
            with(who)
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            content = body
        }

    /** `DELETE /tactics/{publicId}/draft`, with [revision] as the query parameter (left out when null). */
    private fun discard(
        publicId: String,
        revision: String?,
        who: RequestPostProcessor = member(author),
    ): ResultActionsDsl =
        mockMvc.delete("/api/v1/tactics/$publicId/draft") {
            with(who)
            with(mockMvc.withCsrf())
            if (revision != null) param("revision", revision)
        }

    private class Refusal(
        val response: MockHttpServletResponse,
        val errors: List<Pair<String, String>>,
    ) {
        /** One error with this reason; and this path unless [path] is null (Jackson's own place). */
        fun assertOne(
            reason: String,
            path: String?,
        ) {
            assertEquals(1, errors.size, errors.toString())
            assertEquals(reason, errors[0].first, errors.toString())
            if (path != null) assertEquals(path, errors[0].second, errors.toString())
        }
    }

    /** A save (or, with [suffix] "/draft", a draft save) refused with 400 [code]. */
    private fun refused(
        publicId: String,
        body: String,
        suffix: String = "",
        code: String = "tacticRejected",
    ): Refusal {
        val response =
            mockMvc
                .put("/api/v1/tactics/$publicId$suffix") {
                    with(member(author))
                    with(mockMvc.withCsrf())
                    contentType = MediaType.APPLICATION_JSON
                    content = body
                }.andExpect { problem(400, code) }
                .andReturn()
                .response
        return Refusal(response, errors(response))
    }

    /** The JSON Pointers of the null values under [node]. */
    private fun nullsIn(
        node: JsonNode,
        path: String,
    ): List<String> =
        when {
            node.isNull -> listOf(path)
            node.isObject -> node.properties().flatMap { (key, value) -> nullsIn(value, "$path/$key") }
            node.isArray -> node.values().flatMapIndexed { index, value -> nullsIn(value, "$path/$index") }
            else -> emptyList()
        }

    companion object {
        const val CREATE_BODY =
            """{"bossKey":"alpha","content":"total_assault","terrain":"outdoor","armorType":"heavy","difficulty":"insane"}"""

        /** The first member of the spec 6.3 example, as the file writes it. */
        const val FIRST_STUDENT = "\"studentId\": 10001, \"assist\": false"

        private val quote = JsonMapper.builder().build()

        /** [TacticLimits.TITLE] characters without a space, for the read screen's long title. */
        val LONG_TITLE =
            "띄어쓰기없이백자를꽉채운아주긴택틱제목".let {
                it
                    .repeat(
                        TacticLimits.TITLE / it.length + 1,
                    ).take(TacticLimits.TITLE)
            }

        /** Longer than the 160 characters a phone shows open (plan step 7, section 4.1), in two paragraphs. */
        val LONG_DESCRIPTION = "설명이 길면 폰에서는 접어서 보여 준다. ".repeat(12) + "\n\n" + "두 번째 문단도 있다. ".repeat(10)

        /** The spec 6.3 example with one piece of its text replaced. */
        fun example(
            from: String,
            to: String,
        ): String {
            check(from in TacticExample.json) { "Not in the example: $from" }
            return TacticExample.json.replaceFirst(from, to)
        }

        fun documentJson(document: TacticDocument): String = TacticJson.mapper.writeValueAsString(document)

        /**
         * A save body for the base data's boss alpha. [extra] goes into `tactic` as it is, for one
         * `,"score":"4006+"`; the nullable items it leaves out read as null.
         */
        fun saveBody(
            revision: Long,
            document: String = TacticExample.json,
            title: String = "제목",
            description: String = "",
            extra: String = "",
        ): String =
            """{"revision":$revision,"tactic":{"title":${quote.writeValueAsString(title)},""" +
                """"description":${quote.writeValueAsString(description)},"bossKey":"alpha",""" +
                """"content":"total_assault","terrain":"outdoor","armorType":"heavy","difficulty":"insane"$extra,""" +
                """"document":$document}}"""

        /**
         * Short dividers up to the limits of count: under 1 MiB as a request, over 256 KiB in the
         * shape jsonb gives back.
         */
        fun largeDocument(): String {
            val parties =
                (0 until TacticLimits.PARTIES).map { p ->
                    TacticSamples.party(
                        members = emptyList(),
                        startSkills = emptyList(),
                        steps =
                            (0 until TacticLimits.STEPS_PER_PARTY).map { s ->
                                TacticSamples.divider("d$p-$s", "x")
                            },
                    )
                }
            return documentJson(TacticSamples.document(parties))
        }
    }
}
