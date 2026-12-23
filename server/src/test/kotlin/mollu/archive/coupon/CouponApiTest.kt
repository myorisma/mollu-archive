package mollu.archive.coupon

import mollu.archive.account.Role
import mollu.archive.account.TEST_ADMIN_SUBJECT
import mollu.archive.assets.AssetTakedown
import mollu.archive.jooq.tables.references.COUPONS
import mollu.archive.jooq.tables.references.MEMBER_COUPON_CHECKS
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.security.SecurityConfig
import mollu.archive.security.SecurityProblems
import mollu.archive.security.problem
import mollu.archive.security.withCsrf
import mollu.archive.tactic.TacticDbTest
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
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
import tools.jackson.databind.json.JsonMapper
import java.sql.Connection
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.sql.DataSource
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * 쿠폰 (spec 6.2, 8; design standard 89) through MockMvc and the security filters: the admin draft
 * with its strict mapper and refusals, the replace by notice with the picture carried over, the
 * check-row cleanup, the public list with its picture address and takedown, and the member's marks.
 * Every code, address and reward is made up.
 */
class CouponApiTest : TacticDbTest() {
    @Autowired
    lateinit var dataSource: DataSource

    private val json = JsonMapper.builder().build()
    private var adminId = 0L
    private var memberId = 0L

    @BeforeEach
    fun clearCoupons() {
        dsl.execute("truncate table coupons, member_coupon_checks")
        adminId = insertMember(TEST_ADMIN_SUBJECT, role = "admin")
        memberId = insertMember("coupon-member")
    }

    private fun admin(): RequestPostProcessor =
        user(adminId.toString()).roles(SecurityConfig.MEMBER, SecurityConfig.ADMIN)

    private fun member(id: Long = memberId) = memberSessionCookie(id, Role.MEMBER)

    private fun body(response: MockHttpServletResponse): JsonNode =
        json.readTree(response.getContentAsString(Charsets.UTF_8))

    private fun JsonNode.items(): List<JsonNode> = (0 until size()).map { get(it) }

    private fun send(
        path: String,
        content: String,
        post: Boolean = false,
    ): ResultActionsDsl {
        val setup: org.springframework.test.web.servlet.MockHttpServletRequestDsl.() -> Unit = {
            with(admin())
            with(mockMvc.withCsrf())
            contentType = MediaType.APPLICATION_JSON
            this.content = content
        }
        return if (post) mockMvc.post(path, dsl = setup) else mockMvc.put(path, dsl = setup)
    }

    private fun save(content: String) = send(ADMIN, content)

    private fun preview(content: String) = send("$ADMIN/preview", content, post = true)

    private fun refusals(actions: ResultActionsDsl): List<String> {
        val response = actions.andExpect { problem(400, "couponRejected") }.andReturn().response
        return body(response)["errors"].items().map { "${it["reason"].asString()} ${it["path"].asString()}" }
    }

    private fun mark(
        code: String,
        id: Long = memberId,
    ) = mockMvc.put("/api/v1/me/coupons/$code") {
        cookie(member(id))
        with(mockMvc.withCsrf())
    }

    private fun checks(code: String): Int = dsl.fetchCount(MEMBER_COUPON_CHECKS, MEMBER_COUPON_CHECKS.CODE.eq(code))

    private fun openCodes(response: MockHttpServletResponse) = body(response).items().map { it["code"].asString() }

    @Test
    fun `a preview shows the checked coupons and stores nothing`() {
        val answer = body(preview(draft()).andExpect { status { isOk() } }.andReturn().response)
        assertEquals(URL_A, answer["sourceUrl"].asString())
        assertEquals("2026-01-01", answer["noticeDate"].asString())
        assertTrue(answer["savedAt"].isNull)
        val coupon = answer["coupons"][0]
        assertEquals("TESTCODE1", coupon["code"].asString())
        assertEquals(kst(start), coupon["startsAt"].asString())
        assertEquals(
            listOf("pyroxene 300 null", "other 5 테스트 보상"),
            coupon["rewards"].items().map {
                val label = if (it["label"].isNull) "null" else it["label"].asString()
                "${it["item"].asString()} ${it["amount"].asInt()} $label"
            },
        )
        assertTrue(coupon["pictureUrl"].isNull)
        assertEquals(0, dsl.fetchCount(COUPONS))
    }

    @Test
    fun `the strict mapper refuses unknown fields, missing fields, loose values and unknown reward kinds`() {
        val cases =
            mapOf(
                draft().replace("\"noticeDate\"", "\"extra\": 1, \"noticeDate\"") to "unknownProperty /extra",
                """{"sourceUrl": "$URL_A", "coupons": []}""" to "invalidValue /noticeDate",
                draft().replace("\"amount\": 300", "\"amount\": \"300\"") to "invalidValue /coupons/0/rewards/0/amount",
                draft().replace("\"amount\": 300", "\"amount\": 300.5") to "invalidValue /coupons/0/rewards/0/amount",
                draft().replace("\"pyroxene\"", "\"gem\"") to "invalidValue /coupons/0/rewards/0/item",
                draft().replace("\"code\": \"TESTCODE1\"", "\"code\": 12") to "invalidValue /coupons/0/code",
                draft().replace("\"sourceUrl\": \"$URL_A\"", "\"sourceUrl\": \"$URL_A\", \"sourceUrl\": \"$URL_B\"") to
                    "duplicateProperty ",
                "{" to "malformedJson ",
            )
        for ((content, expected) in cases) {
            assertEquals(listOf(expected), refusals(preview(content)), content)
        }
        assertEquals(0, dsl.fetchCount(COUPONS))
    }

    @Test
    fun `a draft that breaks the rules is refused with every field at once`() {
        val bad =
            """
            {
              "sourceUrl": "http://example.invalid/notice",
              "noticeDate": "2026-02-30",
              "coupons": [
                { "code": "BAD-CODE", "startsAt": "2026-01-01T11:00Z", "endsAt": null,
                  "rewards": [] },
                { "code": "TESTCODE2", "startsAt": "2026-01-02T11:00+09:00", "endsAt": "2026-01-01T11:00+09:00",
                  "rewards": [{ "item": "credit", "amount": 0, "label": "크레딧" }, { "item": "other", "amount": 1 }],
                  "pictureKey": "events/key-art/x.webp", "pictureSourceUrl": "http://example.invalid/x.png" },
                { "code": "TESTCODE2", "startsAt": "2026-01-01T11:00+09:00", "endsAt": "2026-01-02T11:00+09:00",
                  "rewards": [{ "item": "pyroxene", "amount": 1 }], "pictureKey": "coupons/picture/abc.webp" }
              ]
            }
            """.trimIndent()
        assertEquals(
            listOf(
                "invalidSourceUrl /sourceUrl",
                "invalidDate /noticeDate",
                "invalidCode /coupons/0/code",
                "invalidTime /coupons/0/startsAt",
                "endRequired /coupons/0/endsAt",
                "invalidValue /coupons/0/rewards",
                "endNotAfterStart /coupons/1/endsAt",
                "invalidValue /coupons/1/rewards/0/amount",
                "invalidValue /coupons/1/rewards/0/label",
                "invalidValue /coupons/1/rewards/1/label",
                "invalidPictureKey /coupons/1/pictureKey",
                "invalidSourceUrl /coupons/1/pictureSourceUrl",
                "duplicateCode /coupons/2/code",
                "invalidValue /coupons/2/pictureSourceUrl",
            ),
            refusals(save(bad)),
        )
        val empty = """{"sourceUrl": "$URL_A", "noticeDate": "2026-01-01", "coupons": []}"""
        assertEquals(listOf("noEntries /coupons"), refusals(save(empty)))
        assertEquals(0, dsl.fetchCount(COUPONS))
    }

    @Test
    fun `a null coupon or reward is refused at its place, not a server error`() {
        val nullCoupon = """{"sourceUrl": "$URL_A", "noticeDate": "2026-01-01", "coupons": [null]}"""
        assertEquals(listOf("invalidValue /coupons/0"), refusals(save(nullCoupon)))
        val nullReward = draft().replace("\"rewards\": [", "\"rewards\": [null, ")
        assertEquals(listOf("invalidValue /coupons/0/rewards/0"), refusals(save(nullReward)))
        assertEquals(0, dsl.fetchCount(COUPONS))
    }

    @Test
    fun `a draft past the caps is refused, one at the caps passes`() {
        val codes = (1..51).map { "TESTCODE$it" }
        assertEquals(listOf("invalidValue /coupons"), refusals(preview(draft(codes = codes))))
        preview(draft(codes = codes.take(50))).andExpect { status { isOk() } }

        val first = """{ "item": "pyroxene", "amount": 300 }"""
        val credit = """{ "item": "credit", "amount": 1 }"""

        // [count] rewards: the `other` one of the draft and count - 1 credits.
        fun rewards(count: Int) = draft().replace(first, List(count - 1) { credit }.joinToString())
        assertEquals(listOf("invalidValue /coupons/0/rewards"), refusals(preview(rewards(11))))
        preview(rewards(10)).andExpect { status { isOk() } }

        val amount = draft().replace("\"amount\": 300", "\"amount\": 1000001")
        assertEquals(listOf("invalidValue /coupons/0/rewards/0/amount"), refusals(preview(amount)))
        preview(draft().replace("\"amount\": 300", "\"amount\": 1000000")).andExpect { status { isOk() } }
        assertEquals(0, dsl.fetchCount(COUPONS))
    }

    @Test
    fun `an admin save and a member mark wait while another session holds the coupon lock`() {
        save(draft()).andExpect { status { isOk() } }
        val pool = Executors.newFixedThreadPool(2)
        try {
            dataSource.connection.use { holder ->
                holder.createStatement().use { it.execute("select pg_advisory_lock(${Coupons.LOCK_KEY})") }
                val saving =
                    pool.submit {
                        save(draft(url = URL_B, codes = listOf("TESTCODE2"))).andExpect { status { isOk() } }
                    }
                val marking = pool.submit { mark("TESTCODE1").andExpect { status { isNoContent() } } }
                try {
                    awaitBlockedBy(holder, 2)
                    assertFalse(saving.isDone || marking.isDone, "both wait for the lock")
                    assertEquals(0, dsl.fetchCount(COUPONS, COUPONS.SOURCE_URL.eq(URL_B)))
                } finally {
                    holder.createStatement().use {
                        it.execute("select pg_advisory_unlock(${Coupons.LOCK_KEY})")
                    }
                }
                saving.get(10, TimeUnit.SECONDS)
                marking.get(10, TimeUnit.SECONDS)
            }
        } finally {
            pool.shutdownNow()
        }
        assertEquals(1, dsl.fetchCount(COUPONS, COUPONS.SOURCE_URL.eq(URL_B)))
        assertEquals(1, checks("testcode1"))
    }

    /** Waits up to 10 s until [count] sessions are blocked by [holder]'s session. */
    private fun awaitBlockedBy(
        holder: Connection,
        count: Int,
    ) {
        val pid =
            holder.createStatement().use { statement ->
                statement.executeQuery("select pg_backend_pid()").use {
                    it.next()
                    it.getInt(1)
                }
            }
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
        while (true) {
            val blocked = dsl.fetchValue(BLOCKED_BY, pid)
            if ((blocked as Number).toInt() >= count) return
            assertTrue(System.nanoTime() < deadline, "only $blocked of $count sessions waited for the lock")
            Thread.sleep(50)
        }
    }

    @Test
    fun `a code is one code in any case, shown as typed`() {
        save(draft(codes = listOf("ABC"))).andExpect { status { isOk() } }
        val response =
            save(draft(url = URL_B, codes = listOf("abc")))
                .andExpect { problem(400, "couponRejected") }
                .andReturn()
                .response
        val error = body(response)["errors"].items().single()
        assertEquals("codeTaken", error["reason"].asString())
        assertEquals(URL_A, error["sourceUrl"].asString())
        val twice = draft(url = URL_B, codes = listOf("XYZ", "xyz"))
        assertEquals(listOf("duplicateCode /coupons/1/code"), refusals(save(twice)))

        // A re-save in another case keeps the mark; the list shows the code as typed.
        mark("abc").andExpect { status { isNoContent() } }
        save(draft(codes = listOf("aBc"))).andExpect { status { isOk() } }
        assertEquals(1, checks("abc"))
        val list = body(mockMvc.get("/api/v1/coupons") { cookie(member()) }.andReturn().response).items().single()
        assertEquals("aBc", list["code"].asString())
        assertTrue(list["redeemed"].asBoolean())
    }

    @Test
    fun `a code stored under another notice is codeTaken with that address`() {
        save(draft()).andExpect { status { isOk() } }
        val response = save(draft(url = URL_B)).andExpect { problem(400, "couponRejected") }.andReturn().response
        val error = body(response)["errors"].items().single()
        assertEquals("codeTaken", error["reason"].asString())
        assertEquals("/coupons/0/code", error["path"].asString())
        assertEquals(URL_A, error["sourceUrl"].asString())
    }

    @Test
    fun `a save replaces its address, keeps the pictures and marks of kept codes, drops the marks of others`() {
        save(draft(codes = listOf("TESTCODE1", "TESTCODE2"), picture = PICTURE)).andExpect {
            status { isOk() }
            jsonPath("$.replaced") { value(0) }
        }
        save(draft(url = URL_B, codes = listOf("OTHERCODE"))).andExpect { status { isOk() } }
        val other = insertMember("coupon-other")
        for (code in listOf("TESTCODE1", "TESTCODE2", "OTHERCODE")) mark(code).andExpect { status { isNoContent() } }
        mark("TESTCODE2", other).andExpect { status { isNoContent() } }

        // TESTCODE2 dropped, TESTCODE3 new; TESTCODE1 comes without a picture, so it keeps its own.
        val response =
            save(draft(codes = listOf("TESTCODE1", "TESTCODE3")))
                .andExpect {
                    status { isOk() }
                    jsonPath("$.replaced") { value(2) }
                }.andReturn()
                .response
        val saved = body(response)["notice"]["coupons"].items().associateBy { it["code"].asString() }
        assertEquals(PICTURE, saved.getValue("TESTCODE1")["pictureKey"].asString())
        assertEquals(PICTURE_SOURCE, saved.getValue("TESTCODE1")["pictureSourceUrl"].asString())
        assertTrue(saved.getValue("TESTCODE3")["pictureKey"].isNull)

        assertEquals(listOf("OTHERCODE", "TESTCODE1", "TESTCODE3"), dsl.fetch(COUPONS).map { it.code!! }.sorted())
        assertEquals(1, checks("testcode1"))
        assertEquals(0, checks("testcode2"))
        assertEquals(1, checks("othercode"))

        // A draft that names another picture uses it.
        save(draft(codes = listOf("TESTCODE1"), picture = PICTURE_2)).andExpect { status { isOk() } }
        assertEquals(PICTURE_2, dsl.fetchValue(COUPONS.PICTURE_KEY, COUPONS.CODE.eq("TESTCODE1")))
    }

    @Test
    fun `the list goes by notice and a delete takes the notice's coupons and their marks`() {
        save(draft(codes = listOf("TESTCODE1", "TESTCODE2"))).andExpect { status { isOk() } }
        save(draft(url = URL_B, codes = listOf("OTHERCODE"), noticeDate = "2026-01-05")).andExpect { status { isOk() } }
        mark("TESTCODE1").andExpect { status { isNoContent() } }
        mark("OTHERCODE").andExpect { status { isNoContent() } }

        val list =
            body(
                mockMvc
                    .get(ADMIN) { with(admin()) }
                    .andExpect { status { isOk() } }
                    .andReturn()
                    .response,
            )
        assertEquals(listOf(URL_B, URL_A), list["notices"].items().map { it["sourceUrl"].asString() })
        val codes = list["notices"][1]["coupons"].items().map { it["code"].asString() }
        assertEquals(listOf("TESTCODE1", "TESTCODE2"), codes)
        assertFalse(list["notices"][0]["savedAt"].isNull)

        mockMvc
            .delete(ADMIN) {
                with(admin())
                with(mockMvc.withCsrf())
                param("sourceUrl", URL_A)
            }.andExpect { status { isNoContent() } }
        assertEquals(listOf("OTHERCODE"), dsl.fetch(COUPONS).map { it.code!! })
        assertEquals(0, checks("testcode1"))
        assertEquals(1, checks("othercode"))

        mockMvc
            .delete(ADMIN) {
                with(admin())
                with(mockMvc.withCsrf())
                param("sourceUrl", URL_A)
            }.andExpect { problem(404, "couponNoticeNotFound") }
    }

    @Test
    fun `the public list has the open coupons only, soonest end first, with redeemed for a member only`() {
        val now = OffsetDateTime.now(ZoneOffset.UTC)
        save(
            draft(
                codes = listOf("LATEEND", "SOONEND", "NOTYET", "ENDED"),
                periods =
                    listOf(
                        now.minusDays(1) to now.plusDays(5),
                        now.minusDays(1) to now.plusDays(1),
                        now.plusDays(1) to now.plusDays(2),
                        now.minusDays(2) to now.minusDays(1),
                    ),
            ),
        ).andExpect { status { isOk() } }
        mark("LATEEND").andExpect { status { isNoContent() } }
        // Only an open coupon may be marked: the screen shows no other.
        mark("ENDED").andExpect { problem(404, "couponNotFound") }
        mark("NOTYET").andExpect { problem(404, "couponNotFound") }
        assertEquals(0, checks("ended") + checks("notyet"))

        val guest =
            mockMvc
                .get("/api/v1/coupons")
                .andExpect {
                    status { isOk() }
                    header { string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")) }
                }.andReturn()
                .response
        assertEquals(listOf("SOONEND", "LATEEND"), openCodes(guest))
        for (item in body(guest).items()) {
            assertFalse(item.has("redeemed"), item.toString())
            assertEquals(URL_A, item["sourceUrl"].asString())
        }

        val signedIn = mockMvc.get("/api/v1/coupons") { cookie(member()) }.andReturn().response
        assertEquals(listOf(false, true), body(signedIn).items().map { it["redeemed"].asBoolean() })
        assertFalse(signedIn.getContentAsString(Charsets.UTF_8).contains("memberCode"))
    }

    @Test
    fun `pictureUrl is the picture's address, and null without a key or while coupons-picture is taken down`() {
        val now = OffsetDateTime.now(ZoneOffset.UTC)
        val periods = listOf(now.minusDays(1) to now.plusDays(1), now.minusDays(1) to now.plusDays(2))
        save(draft(codes = listOf("TESTCODE1"), periods = periods, picture = PICTURE)).andExpect { status { isOk() } }
        save(draft(url = URL_B, codes = listOf("TESTCODE2"), periods = periods)).andExpect { status { isOk() } }

        fun urls() = body(mockMvc.get("/api/v1/coupons").andReturn().response).items().map { it["pictureUrl"] }

        assertEquals(listOf("/images/$PICTURE"), urls().take(1).map { it.asString() })
        assertTrue(urls()[1].isNull)

        for (scope in listOf("coupons/picture/", "")) {
            dsl.deleteFrom(OPERATION_FLAGS).execute()
            dsl
                .insertInto(OPERATION_FLAGS)
                .set(OPERATION_FLAGS.FLAG, AssetTakedown.FLAG)
                .set(OPERATION_FLAGS.SCOPE, scope)
                .set(OPERATION_FLAGS.SET_AT, now)
                .execute()
            assertTrue(urls().all { it.isNull }, scope)
            val admin = body(mockMvc.get(ADMIN) { with(admin()) }.andReturn().response)
            val stored = admin["notices"].items().flatMap { it["coupons"].items() }
            assertTrue(stored.all { it["pictureUrl"].isNull }, scope)
        }
        // Another kind's takedown leaves the coupon pictures.
        dsl.deleteFrom(OPERATION_FLAGS).execute()
        dsl
            .insertInto(OPERATION_FLAGS)
            .set(OPERATION_FLAGS.FLAG, AssetTakedown.FLAG)
            .set(OPERATION_FLAGS.SCOPE, "events/")
            .set(OPERATION_FLAGS.SET_AT, now)
            .execute()
        assertEquals("/images/$PICTURE", urls()[0].asString())
    }

    @Test
    fun `a member marks and unmarks a stored code exactly, idempotently`() {
        save(draft()).andExpect { status { isOk() } }
        mark("TESTCODE1").andExpect { status { isNoContent() } }
        mark("TESTCODE1").andExpect { status { isNoContent() } }
        // Any case is the same code, one mark.
        mark("testcode1").andExpect { status { isNoContent() } }
        assertEquals(1, checks("testcode1"))
        mark("NOSUCHCODE").andExpect { problem(404, "couponNotFound") }

        val unmark = {
            mockMvc
                .delete("/api/v1/me/coupons/TESTCODE1") {
                    cookie(member())
                    with(mockMvc.withCsrf())
                }.andExpect { status { isNoContent() } }
        }
        unmark()
        unmark()
        assertEquals(0, checks("testcode1"))
    }

    @Test
    fun `the list is public, the marks are a member's, the entry is the admin's`() {
        mockMvc.get("/api/v1/coupons").andExpect { status { isOk() } }
        mockMvc
            .put("/api/v1/me/coupons/TESTCODE1") { with(mockMvc.withCsrf()) }
            .andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .delete("/api/v1/me/coupons/TESTCODE1") { with(mockMvc.withCsrf()) }
            .andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc
            .put("/api/v1/me/coupons/TESTCODE1") { cookie(member()) }
            .andExpect { problem(403, SecurityProblems.CSRF) }

        mockMvc.get(ADMIN).andExpect { problem(401, SecurityProblems.UNAUTHENTICATED) }
        mockMvc.get(ADMIN) { cookie(member()) }.andExpect { problem(403, SecurityProblems.FORBIDDEN) }
        for (path in listOf(ADMIN, "$ADMIN/preview")) {
            val setup: org.springframework.test.web.servlet.MockHttpServletRequestDsl.() -> Unit = {
                cookie(member())
                with(mockMvc.withCsrf())
                contentType = MediaType.APPLICATION_JSON
                content = draft()
            }
            val actions = if (path == ADMIN) mockMvc.put(path, dsl = setup) else mockMvc.post(path, dsl = setup)
            actions.andExpect { problem(403, SecurityProblems.FORBIDDEN) }
        }
        mockMvc
            .delete(ADMIN) {
                cookie(member())
                with(mockMvc.withCsrf())
                param("sourceUrl", URL_A)
            }.andExpect { problem(403, SecurityProblems.FORBIDDEN) }
        // The admin's write needs the token too.
        mockMvc
            .put(ADMIN) {
                with(admin())
                contentType = MediaType.APPLICATION_JSON
                content = draft()
            }.andExpect { problem(403, SecurityProblems.CSRF) }
        assertEquals(0, dsl.fetchCount(COUPONS))
    }

    /** Open now: a day ago to 30 days ahead, to the minute. */
    private val start: OffsetDateTime = OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MINUTES).minusDays(1)

    private fun kst(time: OffsetDateTime): String =
        time
            .atZoneSameInstant(ZoneOffset.ofHours(9))
            .toOffsetDateTime()
            .format(DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mmxxx"))

    /** A made-up draft: one coupon per code, each with a pyroxene and an `other` reward. */
    private fun draft(
        url: String = URL_A,
        codes: List<String> = listOf("TESTCODE1"),
        noticeDate: String = "2026-01-01",
        periods: List<Pair<OffsetDateTime, OffsetDateTime>> = codes.map { start to start.plusDays(30) },
        picture: String? = null,
    ): String {
        val coupons =
            codes.zip(periods).joinToString(",") { (code, period) ->
                val pictureFields =
                    picture?.let { """, "pictureKey": "$it", "pictureSourceUrl": "$PICTURE_SOURCE"""" }.orEmpty()
                """
                { "code": "$code", "startsAt": "${kst(period.first)}", "endsAt": "${kst(period.second)}",
                  "rewards": [{ "item": "pyroxene", "amount": 300 }, { "item": "other", "amount": 5, "label": "테스트 보상" }]$pictureFields }
                """.trimIndent()
            }
        return """{"sourceUrl": "$url", "noticeDate": "$noticeDate", "coupons": [$coupons]}"""
    }

    private companion object {
        const val ADMIN = "/api/v1/admin/coupons"
        const val BLOCKED_BY = "select count(*) from pg_stat_activity where ? = any(pg_blocking_pids(pid))"
        const val URL_A = "https://example.invalid/notice/1"
        const val URL_B = "https://example.invalid/notice/2"
        const val PICTURE = "coupons/picture/0123456789ab.webp"
        const val PICTURE_2 = "coupons/picture/ba9876543210.webp"
        const val PICTURE_SOURCE = "https://example.invalid/picture.png"
    }
}
