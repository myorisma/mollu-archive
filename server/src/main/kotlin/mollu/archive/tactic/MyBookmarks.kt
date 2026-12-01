package mollu.archive.tactic

import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.assets.AssetsProperties
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_BOOKMARKS
import mollu.archive.security.CurrentMember
import mollu.archive.security.Viewer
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
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * The member's bookmarks (spec 8, plan step 11, section 6.3): the bookmarked tactics the member
 * may read now, newest bookmark first, 10 a page. The rest stay in the table and come back when
 * they are readable again (spec 3.3: an unreadable tactic is not in the bookmarks).
 *
 * The items are the public list's ([TacticListItems]), so the screen draws one card for both; an
 * item's `publishedAt` is null for a tactic that never was public. The count, the page and its
 * names are statements under one snapshot, as in [MyTacticService].
 */
@Service
class MyBookmarkService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun page(
        viewer: Viewer,
        page: Int,
    ): TacticListResponse {
        require(page >= 1) { "page $page" }
        val mine = TACTIC_BOOKMARKS.USER_ID.eq(viewer.memberId).and(TacticRules.readableBy(viewer))
        val total =
            dsl
                .selectCount()
                .from(TACTIC_BOOKMARKS)
                .join(TACTICS)
                .on(TACTICS.ID.eq(TACTIC_BOOKMARKS.TACTIC_ID))
                .where(mine)
                .fetchSingle()
                .value1()!!
        val records =
            TacticListItems
                .select(dsl)
                .join(TACTIC_BOOKMARKS)
                .on(TACTIC_BOOKMARKS.TACTIC_ID.eq(TACTICS.ID))
                .where(mine)
                // The primary key is (user, tactic): one member's bookmarks differ in the tactic.
                .orderBy(TACTIC_BOOKMARKS.CREATED_AT.desc(), TACTICS.ID.desc())
                .limit(PAGE_SIZE)
                // A Long: a large page number must not overflow into an earlier page.
                .offset((page - 1).toLong() * PAGE_SIZE)
                .fetch()
        return TacticListResponse(
            items = TacticListItems.of(dsl, assets, records),
            page = page,
            totalPages = (total + PAGE_SIZE - 1) / PAGE_SIZE,
            totalCount = total,
        )
    }

    companion object {
        /** As `GET /me/tactics` and the public list. */
        const val PAGE_SIZE = 10
    }
}

/** Members only (SecurityConfig). */
@RestController
@RequestMapping("/api/v1/me/bookmarks")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class MyBookmarkController(
    private val service: MyBookmarkService,
    private val current: CurrentMember,
) {
    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description =
            "One page of ${MyBookmarkService.PAGE_SIZE} of the member's bookmarks that they may read now, " +
                "newest bookmark first, shaped as the public list.",
        content = [MediaContent(schema = Schema(implementation = TacticListResponse::class))],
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
    fun myBookmarks(
        @Parameter(description = "From 1.", schema = Schema(type = "integer", minimum = "1", defaultValue = "1"))
        @RequestParam(required = false)
        page: String?,
    ): TacticListResponse {
        val viewer = current.viewer() ?: throw AccountException(AccountError.NOT_A_MEMBER)
        return service.page(viewer, pageNumber(page))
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
