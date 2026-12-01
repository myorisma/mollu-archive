package mollu.archive.tactic

import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.CurrentMember
import org.jooq.DSLContext
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/** `GET /me/tactics`: one page of the member's own tactics (plan step 8, section 3.2). */
data class MyTacticListResponse(
    /** Most recently changed first (`updatedAt`, then newest row). Empty past the last page. */
    val items: List<MyTacticItem>,
    /** The page asked for, from 1. */
    val page: Int,
    /** 0 when the member has no tactic. */
    val totalPages: Int,
    val totalCount: Int,
) : TacticJsonBody

/** One tactic of the list. No document, so a stored document that no longer reads still lists. */
data class MyTacticItem(
    val publicId: String,
    val title: String,
    val boss: MyTacticBoss,
    val content: Content,
    val difficulty: Difficulty,
    /** The boss conditions' terrain and armor type, for the icons on the line (step 11d). */
    val terrain: Terrain,
    val armorType: ArmorType,
    val visibility: Visibility,
    /** Hidden by an admin. The reason comes in step 14. */
    val hidden: Boolean,
    /** An autosaved draft waits (step 9). */
    val hasDraft: Boolean,
    val updatedAt: Instant,
)

data class MyTacticBoss(
    val key: String,
    val name: String,
)

/**
 * Reads the member's tactics with jOOQ, without the document. The count and the page are two
 * statements under one snapshot, so a save that commits in between cannot make them disagree.
 * Read-only REPEATABLE READ never fails to serialize.
 */
@Service
class MyTacticService(
    private val dsl: DSLContext,
) {
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun page(
        memberId: Long,
        page: Int,
    ): MyTacticListResponse {
        require(page >= 1) { "page $page" }
        val mine = TACTICS.AUTHOR_ID.eq(memberId)
        val total = dsl.fetchCount(TACTICS, mine)
        val items =
            dsl
                .select(
                    TACTICS.PUBLIC_ID,
                    TACTICS.TITLE,
                    TACTICS.BOSS_KEY,
                    BOSSES.NAME,
                    TACTICS.CONTENT,
                    TACTICS.DIFFICULTY,
                    TACTICS.VISIBILITY,
                    TACTICS.HIDDEN_AT,
                    TACTICS.DRAFT_SAVED_AT,
                    TACTICS.UPDATED_AT,
                    TACTICS.TERRAIN,
                    TACTICS.ARMOR_TYPE,
                ).from(TACTICS)
                // tactics.boss_key references bosses: there is always one.
                .join(BOSSES)
                .on(BOSSES.KEY.eq(TACTICS.BOSS_KEY))
                .where(mine)
                .orderBy(TACTICS.UPDATED_AT.desc(), TACTICS.ID.desc())
                .limit(PAGE_SIZE)
                // A Long: a large page number must not overflow into an earlier page.
                .offset((page - 1).toLong() * PAGE_SIZE)
                .fetch { r ->
                    MyTacticItem(
                        publicId = r.value1()!!,
                        title = r.value2()!!,
                        boss = MyTacticBoss(r.value3()!!, r.value4()!!),
                        content = code(r.value5(), { Content.fromCode(it) }),
                        difficulty = code(r.value6(), { Difficulty.fromCode(it) }),
                        terrain = code(r.value11(), { Terrain.fromCode(it) }),
                        armorType = code(r.value12(), { ArmorType.fromCode(it) }),
                        visibility = code(r.value7(), { Visibility.fromCode(it) }),
                        hidden = r.value8() != null,
                        // tactics_draft_pair_check: the draft and its time are set together.
                        hasDraft = r.value9() != null,
                        updatedAt = r.value10()!!.toInstant(),
                    )
                }
        return MyTacticListResponse(
            items = items,
            page = page,
            totalPages = (total + PAGE_SIZE - 1) / PAGE_SIZE,
            totalCount = total,
        )
    }

    /** The column checks allow only known codes, so an unknown one is a broken database. */
    private fun <T> code(
        value: String?,
        fromCode: (String) -> T?,
    ): T = checkNotNull(value?.let(fromCode)) { "Unknown code in the tactics table: $value" }

    companion object {
        /** Fixed (decision 7). */
        const val PAGE_SIZE = 10
    }
}

/** Members only (SecurityConfig). */
@RestController
@RequestMapping("/api/v1/me/tactics")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class MyTacticController(
    private val service: MyTacticService,
    private val current: CurrentMember,
) {
    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "One page of ${MyTacticService.PAGE_SIZE} of the member's tactics.",
        content = [MediaContent(schema = Schema(implementation = MyTacticListResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `invalidPage`. The page is not a whole number of at least 1.",
        content = [
            MediaContent(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = TacticProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. Not logged in as a member.",
        content = [
            MediaContent(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun myTactics(
        // Text, read here: Spring's own conversion would answer a non-number without our code.
        @Parameter(description = "From 1.", schema = Schema(type = "integer", minimum = "1", defaultValue = "1"))
        @RequestParam(required = false)
        page: String?,
    ): MyTacticListResponse {
        val memberId = current.viewer()?.memberId ?: throw AccountException(AccountError.NOT_A_MEMBER)
        return service.page(memberId, pageNumber(page))
    }

    @ExceptionHandler(TacticException::class)
    fun tacticProblem(error: TacticException): ResponseEntity<TacticProblem> {
        val body = TacticProblem.of(error.code, error.errors, error.currentRevision)
        return ResponseEntity
            .status(body.status)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body)
    }
}

/** Digits only: no sign, no space, no `1e2`. */
private val PAGE = Regex("^[0-9]{1,10}$")

/**
 * The `page` parameter of the member's lists (`GET /me/tactics`, `GET /me/bookmarks`), read as
 * text: Spring's own conversion would answer a non-number without our code. 1 when it is not
 * given; anything but a whole number of at least 1 is `invalidPage`.
 */
fun pageNumber(page: String?): Int =
    if (page == null) {
        1
    } else {
        page.takeIf { PAGE.matches(it) }?.toIntOrNull()?.takeIf { it >= 1 }
            ?: throw TacticException(TacticProblemCode.INVALID_PAGE)
    }
