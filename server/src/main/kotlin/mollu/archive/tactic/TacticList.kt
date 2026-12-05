package mollu.archive.tactic

import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.Parameters
import io.swagger.v3.oas.annotations.enums.ParameterIn
import io.swagger.v3.oas.annotations.media.ArraySchema
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import jakarta.servlet.http.HttpServletRequest
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_LOBBY_BACKGROUNDS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_LIKES
import mollu.archive.jooq.tables.references.TACTIC_PARTIES
import mollu.archive.jooq.tables.references.TACTIC_PARTY_MEMBERS
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.security.CurrentMember
import mollu.archive.security.Viewer
import mollu.archive.tactic.document.TacticDocument
import org.jooq.Condition
import org.jooq.DSLContext
import org.jooq.Record
import org.jooq.Select
import org.jooq.SelectOnConditionStep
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
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * `GET /tactics`: one page of the public tactics (plan step 11, section 4), or with `liked=true` of
 * the tactics the member liked (spec 8, 2026-12-05).
 */
data class TacticListResponse(
    /** In the order asked for (`sort`). Empty past the last page. */
    val items: List<TacticListItem>,
    /** The page asked for, from 1. */
    val page: Int,
    /** 0 when nothing matches. */
    val totalPages: Int,
    val totalCount: Int,
) : TacticJsonBody

/**
 * What the list's card draws, not the document. From 2026-12-05 that is the My tactics card
 * (spec 8 `GET /tactics`, direction.md 5.9): the boss with its pictures, the party count, the score
 * and the party 1 preview, with the same names and rules as a [MyTacticItem], and the like mark:
 * the count and whether the viewer liked it.
 * The liked filter draws the same card (spec 14 item 74). The preview is empty when the stored
 * document no longer reads back.
 */
data class TacticListItem(
    val publicId: String,
    val title: String,
    val boss: MyTacticBoss,
    val content: Content,
    val difficulty: Difficulty,
    val terrain: Terrain,
    val armorType: ArmorType,
    val author: TacticAuthor,
    val likeCount: Int,
    /** The viewer liked the tactic; always false for a visitor (spec 8, 2026-12-05). */
    val liked: Boolean,
    /**
     * The first time the tactic was public. Always set in the public list; null under the liked
     * filter for a tactic shared by link only, or private and the viewer's own, that never was public.
     */
    val publishedAt: Instant?,
    /** The parties of the published document, empty ones too; 0 when there is none. */
    val partyCount: Int,
    /** As written: free text, null or empty when there is none (spec 6.5). */
    val score: String?,
    /** Party 1 of the published document. */
    val preview: MyTacticPreview,
    /** The students [preview] points at, in id order, each once. */
    val students: List<TacticStudent>,
)

/**
 * How a [TacticListItem] is read, for the public list and its liked filter ([TacticListService]),
 * so that every card is one shape from one query: the columns, the likes
 * counted for each row, and the party 1 preview cut from the stored document.
 */
object TacticListItems {
    private val log = LoggerFactory.getLogger(TacticListItems::class.java)

    /**
     * What an item needs, from the tactics with their author, boss and the boss's lobby background
     * for the terrain, with [viewerId]'s likes (null: a visitor). The caller adds the rest.
     */
    fun select(
        dsl: DSLContext,
        viewerId: Long?,
    ): SelectOnConditionStep<Record> =
        dsl
            .select(
                listOf(
                    TACTICS.PUBLIC_ID,
                    TACTICS.TITLE,
                    TACTICS.BOSS_KEY,
                    BOSSES.NAME,
                    TACTICS.CONTENT,
                    TACTICS.DIFFICULTY,
                    TACTICS.TERRAIN,
                    TACTICS.ARMOR_TYPE,
                    USERS.DISPLAY_NAME,
                    TacticCards.likeCount,
                    TacticCards.likedBy(viewerId),
                    TACTICS.PUBLISHED_AT,
                    TACTICS.SCORE,
                    TACTICS.DOCUMENT,
                ) + TacticCards.pictureColumns,
            ).from(TACTICS)
            // Both are foreign keys: there is always one.
            .join(USERS)
            .on(USERS.ID.eq(TACTICS.AUTHOR_ID))
            .join(BOSSES)
            .on(BOSSES.KEY.eq(TACTICS.BOSS_KEY))
            .leftJoin(BOSS_LOBBY_BACKGROUNDS)
            .on(TacticCards.lobbyBackground)

    /** The items of [records] from [select], in their order. The names are read once for all. */
    fun of(
        dsl: DSLContext,
        assets: AssetsProperties,
        records: List<Record>,
    ): List<TacticListItem> {
        val rows = records.map { Row(it) }
        val takenDown = TacticCards.takenDown(dsl, records)
        val students = dsl.tacticStudents(rows.flatMap { it.studentIds }.toSet(), assets)
        return rows.map { it.item(students, takenDown, assets) }
    }

    /** One row with what its card shows. */
    private class Row(
        private val record: Record,
    ) {
        private val document = readDocument(record)
        private val preview = TacticCards.previewOf(document)

        /**
         * Null when it no longer reads back. Only what [StoredTacticJson] lets out is logged: the
         * tactic, the kind of the error and its masked path. Jackson's message quotes the document.
         */
        private fun readDocument(record: Record): TacticDocument? =
            try {
                StoredTacticJson.readDocument(record.get(TACTICS.DOCUMENT)!!.data(), record.get(TACTICS.PUBLIC_ID)!!)
            } catch (error: UnreadableStoredJsonException) {
                log.warn("{}; its card preview is left empty", error.message)
                null
            }

        val studentIds: Set<Int>
            get() = preview.members.map { it.studentId }.toSet()

        fun item(
            students: List<TacticStudent>,
            takenDown: Set<String>,
            assets: AssetsProperties,
        ): TacticListItem {
            val ownStudents = studentIds
            val difficulty = code(record.get(TACTICS.DIFFICULTY)) { Difficulty.fromCode(it) }
            return TacticListItem(
                publicId = record.get(TACTICS.PUBLIC_ID)!!,
                title = record.get(TACTICS.TITLE)!!,
                boss = TacticCards.bossOf(record, difficulty, takenDown, assets),
                content = code(record.get(TACTICS.CONTENT)) { Content.fromCode(it) },
                difficulty = difficulty,
                terrain = code(record.get(TACTICS.TERRAIN)) { Terrain.fromCode(it) },
                armorType = code(record.get(TACTICS.ARMOR_TYPE)) { ArmorType.fromCode(it) },
                author = TacticAuthor(record.get(USERS.DISPLAY_NAME)!!),
                likeCount = TacticCards.likeCountOf(record),
                liked = TacticCards.likedOf(record),
                // tactics_published_check: a public tactic has one.
                publishedAt = record.get(TACTICS.PUBLISHED_AT)?.toInstant(),
                partyCount = TacticCards.partyCountOf(document),
                score = record.get(TACTICS.SCORE),
                preview = preview,
                students = students.filter { it.id in ownStudents },
            )
        }

        /** The column checks allow only known codes, so an unknown one is a broken database. */
        private fun <T> code(
            value: String?,
            fromCode: (String) -> T?,
        ): T = checkNotNull(value?.let(fromCode)) { "Unknown code in the tactics table: $value" }
    }
}

/**
 * The public tactic list (plan step 11, sections 4 and 5), in jOOQ: public and not hidden
 * ([TacticRules.listed]), the same for every viewer, so it takes none.
 *
 * A student condition is one `exists` or `not exists` over the party summary, the party count is
 * its rows, and the likes are counted when read. Only the page's documents are read, with the
 * strict mapper. One that no longer reads back costs its own item the card preview and is logged,
 * not the page (the read of that one tactic still fails).
 *
 * The count, the page and its names are statements under one snapshot, as in [MyTacticService].
 */
@Service
class TacticListService(
    private val dsl: DSLContext,
    private val references: TacticReferences,
    private val assets: AssetsProperties,
) {
    /**
     * [viewer] matters only to the liked filter, which a visitor may not use (401
     * `unauthenticated`, the same answer as a member path).
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun page(
        query: TacticListQuery,
        viewer: Viewer?,
    ): TacticListResponse {
        val likesOf = if (query.liked) viewer ?: throw AccountException(AccountError.NOT_A_MEMBER) else null
        requireKnown(query)
        val total = countQuery(dsl, query, likesOf).fetchSingle().value1()!!
        return TacticListResponse(
            items = TacticListItems.of(dsl, assets, pageQuery(dsl, query, likesOf, viewer).fetch()),
            page = query.page,
            totalPages = (total + PAGE_SIZE - 1) / PAGE_SIZE,
            totalCount = total,
        )
    }

    /** A student or boss that does not exist is a mistake in the address, not "no tactic". */
    private fun requireKnown(query: TacticListQuery) {
        val known =
            references.students(query.studentIds).size == query.studentIds.size &&
                query.bossKey?.let { dsl.fetchExists(BOSSES, BOSSES.KEY.eq(it)) } != false
        if (!known) throw TacticException(TacticProblemCode.INVALID_FILTER)
    }

    companion object {
        /** As `GET /me/tactics`. */
        const val PAGE_SIZE = 10

        /** How many tactics match. [likesOf]: the liked filter's member, or null for the public set. */
        fun countQuery(
            dsl: DSLContext,
            query: TacticListQuery,
            likesOf: Viewer?,
        ) = dsl.selectCount().from(TACTICS).where(conditionOf(query, likesOf))

        /** The page's rows, under the same condition as [countQuery], each with whether [viewer] liked it. */
        fun pageQuery(
            dsl: DSLContext,
            query: TacticListQuery,
            likesOf: Viewer?,
            viewer: Viewer?,
        ): Select<out Record> {
            // Only the liked filter holds tactics that never were public; they come last (spec 8).
            // The public set has no null, so it keeps the plain order its index serves.
            val published = TACTICS.PUBLISHED_AT.desc().let { if (likesOf != null) it.nullsLast() else it }
            val newest = listOf(published, TACTICS.ID.desc())
            val order =
                when (query.sort) {
                    TacticSort.RECENT -> newest
                    TacticSort.LIKES -> listOf(TacticCards.likeCount.desc()) + newest
                }
            return TacticListItems
                .select(dsl, viewer?.memberId)
                .where(conditionOf(query, likesOf))
                .orderBy(order)
                .limit(PAGE_SIZE)
                // A Long: a large page number must not overflow into an earlier page.
                .offset((query.page - 1).toLong() * PAGE_SIZE)
        }

        /**
         * The list's read rule and every filter given, all at once. With the liked filter the set
         * is the tactics the member liked and may read now (spec 3.3), link-shared ones and their own
         * private ones included, instead of the public tactics.
         */
        private fun conditionOf(
            query: TacticListQuery,
            likesOf: Viewer?,
        ): Condition {
            val conditions =
                if (likesOf == null) {
                    mutableListOf(TacticRules.listed)
                } else {
                    mutableListOf(
                        TacticRules.readableBy(likesOf),
                        DSL.exists(
                            DSL
                                .selectOne()
                                .from(TACTIC_LIKES)
                                .where(
                                    TACTIC_LIKES.TACTIC_ID.eq(TACTICS.ID),
                                    TACTIC_LIKES.USER_ID.eq(likesOf.memberId),
                                ),
                        ),
                    )
                }
            query.bossKey?.let { conditions += TACTICS.BOSS_KEY.eq(it) }
            query.content?.let { conditions += TACTICS.CONTENT.eq(it.code) }
            query.terrain?.let { conditions += TACTICS.TERRAIN.eq(it.code) }
            query.armorType?.let { conditions += TACTICS.ARMOR_TYPE.eq(it.code) }
            query.difficulty?.let { conditions += TACTICS.DIFFICULTY.eq(it.code) }
            // Included: as the member's own, in any party. A borrowed one does not count.
            query.include.forEach {
                conditions += hasMember(it, TACTIC_PARTY_MEMBERS.ASSIST.isFalse, query.gradeMatch)
            }
            // Excluded: in any slot, borrowed or not.
            query.exclude.forEach {
                conditions += DSL.not(hasMember(StudentCondition(it, null), DSL.noCondition(), query.gradeMatch))
            }
            query.assist?.let {
                conditions += hasMember(it, TACTIC_PARTY_MEMBERS.ASSIST.isTrue, query.gradeMatch)
            }
            if (query.minParties != null || query.maxParties != null) {
                // The summary has a row for each party with a student, and no other.
                val parties =
                    DSL.field(
                        DSL.selectCount().from(TACTIC_PARTIES).where(TACTIC_PARTIES.TACTIC_ID.eq(TACTICS.ID)),
                    )
                // Only the bounds given: each one counts the rows once more.
                query.minParties?.let { conditions += parties.ge(it) }
                query.maxParties?.let { conditions += parties.le(it) }
            }
            return DSL.and(conditions)
        }

        /**
         * A member row of the tactic for the student, its slot as [slot] says. With a grade, the
         * same row must satisfy it; a row without a grade satisfies none.
         */
        private fun hasMember(
            student: StudentCondition,
            slot: Condition,
            match: GradeMatch,
        ): Condition {
            val column = TACTIC_PARTY_MEMBERS.GRADE
            val grade =
                student.grade?.toShort()?.let {
                    when (match) {
                        GradeMatch.AT_MOST -> column.le(it)
                        GradeMatch.EXACT -> column.eq(it)
                        GradeMatch.AT_LEAST -> column.ge(it)
                    }
                } ?: DSL.noCondition()
            return DSL.exists(
                DSL
                    .selectOne()
                    .from(TACTIC_PARTY_MEMBERS)
                    .where(
                        TACTIC_PARTY_MEMBERS.TACTIC_ID.eq(TACTICS.ID),
                        TACTIC_PARTY_MEMBERS.STUDENT_ID.eq(student.studentId),
                        slot,
                        grade,
                    ),
            )
        }
    }
}

/**
 * Anyone (SecurityConfig); the liked filter members only, checked here. The writes of the same
 * path are [TacticController]'s.
 */
@RestController
@RequestMapping("/api/v1/tactics")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class TacticListController(
    private val service: TacticListService,
    private val current: CurrentMember,
) {
    // The parameters are read raw (TacticListQuery.parse), so they are described here.
    @GetMapping
    @Parameters(
        Parameter(
            name = "boss",
            `in` = ParameterIn.QUERY,
            description = "A boss key.",
            schema = Schema(type = "string"),
        ),
        Parameter(
            name = "content",
            `in` = ParameterIn.QUERY,
            schema = Schema(type = "string", allowableValues = ["total_assault", "grand_assault"]),
        ),
        Parameter(
            name = "terrain",
            `in` = ParameterIn.QUERY,
            schema = Schema(type = "string", allowableValues = ["street", "outdoor", "indoor"]),
        ),
        Parameter(
            name = "armorType",
            `in` = ParameterIn.QUERY,
            schema = Schema(type = "string", allowableValues = ["light", "heavy", "special", "elastic", "composite"]),
        ),
        Parameter(
            name = "difficulty",
            `in` = ParameterIn.QUERY,
            schema =
                Schema(
                    type = "string",
                    allowableValues = [
                        "normal", "hard", "very_hard", "hardcore", "extreme", "insane", "torment", "lunatic",
                    ],
                ),
        ),
        Parameter(
            name = "include",
            `in` = ParameterIn.QUERY,
            description =
                "`studentId` or `studentId:grade`, repeated. All of them are in the tactic as the " +
                    "member's own, not as an assist. Grade 1 to 5 is the stars, 6 to 9 the unique weapon's 1 to 4.",
            array = ArraySchema(maxItems = TacticListQuery.MAX_INCLUDE, schema = Schema(type = "string")),
        ),
        Parameter(
            name = "exclude",
            `in` = ParameterIn.QUERY,
            description = "Student ids, repeated. None of them is in the tactic, in any slot.",
            array = ArraySchema(maxItems = TacticListQuery.MAX_EXCLUDE, schema = Schema(type = "string")),
        ),
        Parameter(
            name = "assist",
            `in` = ParameterIn.QUERY,
            description = "`studentId` or `studentId:grade`: the student borrowed as the assist.",
            schema = Schema(type = "string"),
        ),
        Parameter(
            name = "gradeMatch",
            `in` = ParameterIn.QUERY,
            description = "How every grade of `include` and `assist` compares.",
            schema = Schema(type = "string", allowableValues = ["atMost", "exact", "atLeast"], defaultValue = "atMost"),
        ),
        Parameter(
            name = "minParties",
            `in` = ParameterIn.QUERY,
            description = "Parties with a student, at least.",
            schema = Schema(type = "integer", minimum = "1", maximum = "20"),
        ),
        Parameter(
            name = "maxParties",
            `in` = ParameterIn.QUERY,
            description = "Parties with a student, at most.",
            schema = Schema(type = "integer", minimum = "1", maximum = "20"),
        ),
        Parameter(
            name = "sort",
            `in` = ParameterIn.QUERY,
            schema = Schema(type = "string", allowableValues = ["recent", "likes"], defaultValue = "recent"),
        ),
        Parameter(
            name = "page",
            `in` = ParameterIn.QUERY,
            description = "From 1.",
            schema = Schema(type = "integer", minimum = "1", defaultValue = "1"),
        ),
        Parameter(
            name = "liked",
            `in` = ParameterIn.QUERY,
            description =
                "Members only. `true`: the tactics the member liked and may read now (link-shared and " +
                    "their own private ones included) instead of the public tactics; the other filters and the " +
                    "sort still apply, and a tactic never public comes last under `recent`.",
            schema = Schema(type = "boolean", defaultValue = "false"),
        ),
    )
    @ApiResponse(
        responseCode = "200",
        description =
            "One page of ${TacticListService.PAGE_SIZE} public tactics (or, with `liked=true`, " +
                "liked ones) that match every filter given.",
        content = [MediaContent(schema = Schema(implementation = TacticListResponse::class))],
    )
    @ApiResponse(
        responseCode = "401",
        description = "`code`: `unauthenticated`. `liked=true` without a member login.",
        content = [
            MediaContent(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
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
    fun publicTactics(request: HttpServletRequest): TacticListResponse =
        service.page(TacticListQuery.parse(request.parameterMap), current.viewer())

    @ExceptionHandler(TacticException::class)
    fun tacticProblem(error: TacticException): ResponseEntity<TacticProblem> {
        val body = TacticProblem.of(error.code, error.errors, error.currentRevision)
        return ResponseEntity
            .status(body.status)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body)
    }
}
