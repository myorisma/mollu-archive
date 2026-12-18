package mollu.archive.tactic

import com.fasterxml.jackson.annotation.JsonInclude
import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.Parameters
import io.swagger.v3.oas.annotations.enums.ParameterIn
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import jakarta.servlet.http.HttpServletRequest
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_LOBBY_BACKGROUNDS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.picture.CardPictures
import mollu.archive.security.CurrentMember
import mollu.archive.tactic.document.CodeValue
import mollu.archive.tactic.document.codeValueOf
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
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
import org.springframework.web.bind.annotation.RestController
import java.math.BigDecimal
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/** `GET /me/tactics`: one page of the member's own tactics (plan step 8, section 3.2; spec 7). */
data class MyTacticListResponse(
    /** In the order [MyTacticSort] says. Empty past the last page. */
    val items: List<MyTacticItem>,
    /** The page asked for, from 1. */
    val page: Int,
    /** 0 when the member has no tactic. */
    val totalPages: Int,
    val totalCount: Int,
) : TacticJsonBody

/**
 * One tactic of the list, the My tactics card (spec 7, v7). The party count, the preview and the
 * score are of the saved version, also when a draft waits. A stored document that no longer reads
 * back still lists, with no party and an empty preview.
 */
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
    /** Hidden by an admin. */
    val hidden: Boolean,
    /** Why, verbatim (spec 11.4, design 59.3). Left out when not hidden. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    val hiddenReason: String? = null,
    /** The pictures an admin removed in the last 30 days that it still points at (design standard 60 ④); 0 when none. */
    val removedPictures: Int = 0,
    /** An autosaved draft waits (step 9). */
    val hasDraft: Boolean,
    val createdAt: Instant,
    val updatedAt: Instant,
    /** The parties of the saved document, empty ones too; 0 when there is none. */
    val partyCount: Int,
    /** As written: free text, null or empty when there is none (spec 6.5). */
    val score: String?,
    /** Party 1 of the saved document. */
    val preview: MyTacticPreview,
    /** The students [preview] points at, in id order, each once (as in the read response). */
    val students: List<TacticStudent>,
    /**
     * As in `GET /tactics`, for the like mark of the same card (2026-12-05): the tactic's likes,
     * private and link-shared ones too, and whether the member liked their own tactic.
     */
    val likeCount: Int,
    val liked: Boolean,
)

/** The tactic's boss and the two pictures of the card (spec 11.1 "My tactics card boss pictures"). */
data class MyTacticBoss(
    val key: String,
    val name: String,
    /**
     * The illustration for the tactic's difficulty: the Insane one for INSANE, TORMENT and LUNATIC
     * when the boss has one, else the banner. Null when there is no picture or it is taken down.
     */
    val portraitUrl: String?,
    /** The boss's lobby background for the tactic's terrain; null when there is none. */
    val lobbyBgUrl: String?,
    /**
     * The face point and scale of [portraitUrl]'s picture; 50, 50 and 1 when it has none or there is
     * no picture.
     */
    val portraitFace: PortraitFace,
    /**
     * The boss's attack type for the tactic's difficulty (spec 5 "공격 타입 (boss)"): the Insane value
     * for INSANE, TORMENT and LUNATIC, else the one below; null when unknown.
     */
    val attackType: BossAttackType?,
)

/**
 * Where the boss's face is in a picture, in percent of its width ([x]) and height ([y]), 0 to 100,
 * and how high the card draws the picture ([scale], a share of the card's height, 0.5 to 1.5; 1
 * when the picture has none).
 */
data class PortraitFace(
    val x: Int,
    val y: Int,
    val scale: Double,
) {
    companion object {
        val CENTER = PortraitFace(50, 50, 1.0)

        /** From a picture's face columns: [CENTER] without a face point, scale 1 without a scale. */
        fun of(
            x: Short?,
            y: Short?,
            scale: BigDecimal?,
        ): PortraitFace =
            if (x == null ||
                y == null
            ) {
                CENTER
            } else {
                PortraitFace(x.toInt(), y.toInt(), scale?.toDouble() ?: 1.0)
            }
    }
}

/** What the card draws of party 1 (spec 7). */
data class MyTacticPreview(
    /** The filled slots of party 1, in slot order. */
    val members: List<MyTacticPreviewMember>,
    /** The 시작 스킬 order of party 1, student IDs as the document stores them. */
    val startSkills: List<Int>,
)

data class MyTacticPreviewMember(
    /** The slot's place in the party, 1 to 6: strikers 1 to 4, then specials 5 and 6. */
    val slot: Int,
    val studentId: Int,
    val assist: Boolean,
)

/** The orders of My tactics (direction.md 41). */
enum class MyTacticSort(
    override val code: String,
) : CodeValue {
    /** Newest created first, then the newest row. */
    CREATED("created"),

    /** The like count, most first; the newer created first when equal. */
    LIKES("likes"),
}

/**
 * The query string of `GET /me/tactics`: the tactic list's filters and page, read by
 * [TacticListQuery.parse] with its rules, plus [visibility] and the screen's own [sort]. `liked` is
 * not taken (direction.md 41).
 */
data class MyTacticQuery(
    val filters: TacticListQuery,
    /** Null: every tactic. */
    val visibility: Visibility?,
    val sort: MyTacticSort,
) {
    companion object {
        private val OWN = setOf("sort", "visibility", "liked")

        /** @throws TacticException `invalidPage` for the page, `invalidFilter` for the rest. */
        fun parse(parameters: Map<String, Array<String>>): MyTacticQuery {
            fun <T : Any> own(
                name: String,
                fromCode: (String) -> T?,
            ): T? {
                val values = parameters[name] ?: return null
                return values.singleOrNull()?.let(fromCode) ?: throw TacticException(TacticProblemCode.INVALID_FILTER)
            }
            return MyTacticQuery(
                filters = TacticListQuery.parse(parameters - OWN),
                visibility = own("visibility") { Visibility.fromCode(it) },
                sort = own("sort") { codeValueOf<MyTacticSort>(it) } ?: MyTacticSort.CREATED,
            )
        }
    }
}

/**
 * Reads the member's tactics with jOOQ. The count, the page (with its boss pictures and its likes
 * in the same query), the takedown flags and the page's students are four statements under one
 * snapshot, so a save that commits in between cannot make them disagree. Read-only REPEATABLE READ never fails to
 * serialize. Only the page's documents are read, with the strict mapper; one that no longer reads
 * back costs its own item the preview and is logged, not the page.
 */
@Service
class MyTacticService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val list: TacticListService,
    private val pictures: CardPictures,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun page(
        memberId: Long,
        query: MyTacticQuery,
    ): MyTacticListResponse {
        val page = query.filters.page
        list.requireKnown(query.filters)
        val mine =
            DSL.and(
                listOfNotNull(
                    TACTICS.AUTHOR_ID.eq(memberId),
                    query.visibility?.let { TACTICS.VISIBILITY.eq(it.code) },
                ) + TacticListService.filtersOf(query.filters),
            )
        val newest = listOf(TACTICS.CREATED_AT.desc(), TACTICS.ID.desc())
        val total = dsl.fetchCount(TACTICS, mine)
        val records =
            dsl
                .select(
                    listOf(
                        TACTICS.ID,
                        TACTICS.PUBLIC_ID,
                        TACTICS.TITLE,
                        TACTICS.BOSS_KEY,
                        BOSSES.NAME,
                        TACTICS.CONTENT,
                        TACTICS.DIFFICULTY,
                        TACTICS.VISIBILITY,
                        TACTICS.HIDDEN_AT,
                        TACTICS.HIDDEN_REASON,
                        TACTICS.DRAFT_SAVED_AT,
                        TACTICS.CREATED_AT,
                        TACTICS.UPDATED_AT,
                        TACTICS.TERRAIN,
                        TACTICS.ARMOR_TYPE,
                        TACTICS.SCORE,
                        TACTICS.DOCUMENT,
                        TacticCards.likeCount,
                        TacticCards.likedBy(memberId),
                    ) + TacticCards.pictureColumns,
                ).from(TACTICS)
                // tactics.boss_key references bosses: there is always one.
                .join(BOSSES)
                .on(BOSSES.KEY.eq(TACTICS.BOSS_KEY))
                .leftJoin(BOSS_LOBBY_BACKGROUNDS)
                .on(TacticCards.lobbyBackground)
                .where(mine)
                .orderBy(
                    when (query.sort) {
                        MyTacticSort.CREATED -> newest
                        MyTacticSort.LIKES -> listOf(TacticCards.likeCount.desc()) + newest
                    },
                ).limit(PAGE_SIZE)
                // A Long: a large page number must not overflow into an earlier page.
                .offset((page - 1).toLong() * PAGE_SIZE)
                .fetch()
        val (rows, students) = TacticCardRow.of(dsl, assets, records, log, "My tactics preview")
        val removed = pictures.removedCounts(rows.map { it.record.get(TACTICS.ID)!! })
        val items =
            rows.map { row ->
                val r = row.record
                MyTacticItem(
                    publicId = r.get(TACTICS.PUBLIC_ID)!!,
                    title = r.get(TACTICS.TITLE)!!,
                    boss = row.boss,
                    content = row.content,
                    difficulty = row.difficulty,
                    terrain = row.terrain,
                    armorType = row.armorType,
                    visibility = tacticCode(r.get(TACTICS.VISIBILITY)) { Visibility.fromCode(it) },
                    hidden = r.get(TACTICS.HIDDEN_AT) != null,
                    hiddenReason = r.get(TACTICS.HIDDEN_AT)?.let { r.get(TACTICS.HIDDEN_REASON) },
                    removedPictures = removed[r.get(TACTICS.ID)] ?: 0,
                    // tactics_draft_pair_check: the draft and its time are set together.
                    hasDraft = r.get(TACTICS.DRAFT_SAVED_AT) != null,
                    createdAt = r.get(TACTICS.CREATED_AT)!!.toInstant(),
                    updatedAt = r.get(TACTICS.UPDATED_AT)!!.toInstant(),
                    partyCount = row.partyCount,
                    score = r.get(TACTICS.SCORE),
                    preview = row.preview,
                    students = row.studentsOf(students),
                    likeCount = row.likeCount,
                    liked = row.liked,
                )
            }
        return MyTacticListResponse(
            items = items,
            page = page,
            totalPages = (total + PAGE_SIZE - 1) / PAGE_SIZE,
            totalCount = total,
        )
    }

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
    // The parameters are read raw (MyTacticQuery.parse): the tactic list's (TacticListController)
    // but `liked`, which MyTacticFiltersOpenApiCustomizer copies here, plus the page and these two.
    @GetMapping
    @Parameters(
        Parameter(
            name = "visibility",
            `in` = ParameterIn.QUERY,
            description = "Only the tactics of this visibility.",
            schema = Schema(type = "string", allowableValues = ["private", "link", "public"]),
        ),
        Parameter(
            name = "sort",
            `in` = ParameterIn.QUERY,
            description =
                "`created`: newest created first. `likes`: most liked first, the newer created first when equal.",
            schema = Schema(type = "string", allowableValues = ["created", "likes"], defaultValue = "created"),
        ),
        Parameter(
            name = "page",
            `in` = ParameterIn.QUERY,
            description = "From 1.",
            schema = Schema(type = "integer", minimum = "1", defaultValue = "1"),
        ),
    )
    @ApiResponse(
        responseCode = "200",
        description =
            "One page of ${MyTacticService.PAGE_SIZE} of the member's tactics that match every filter given, with " +
                "the filters of `GET /tactics` (`liked` aside).",
        content = [MediaContent(schema = Schema(implementation = MyTacticListResponse::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description =
            "`code`: `invalidPage` (the page is not a whole number of at least 1) or `invalidFilter` " +
                "(another parameter is not valid, or names a student or boss that does not exist).",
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
    fun myTactics(request: HttpServletRequest): MyTacticListResponse {
        val memberId = current.viewer()?.memberId ?: throw AccountException(AccountError.NOT_A_MEMBER)
        return service.page(memberId, MyTacticQuery.parse(request.parameterMap))
    }

    @ExceptionHandler(TacticException::class)
    fun tacticProblem(error: TacticException): ResponseEntity<TacticProblem> = tacticProblemResponse(error)
}
