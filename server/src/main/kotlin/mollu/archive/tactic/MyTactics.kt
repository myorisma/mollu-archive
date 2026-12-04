package mollu.archive.tactic

import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_LOBBY_BACKGROUNDS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.CurrentMember
import mollu.archive.tactic.document.TacticDocument
import org.jooq.DSLContext
import org.jooq.Record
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
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import java.math.BigDecimal
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/** `GET /me/tactics`: one page of the member's own tactics (plan step 8, section 3.2; spec 7). */
data class MyTacticListResponse(
    /** Newest created first (`createdAt`, then newest row). Empty past the last page. */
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
    /** Hidden by an admin. The reason comes in step 14. */
    val hidden: Boolean,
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

/**
 * Reads the member's tactics with jOOQ. The count, the page (with its boss pictures in the same
 * query), the takedown flags and the page's students are four statements under one snapshot, so a
 * save that commits in between cannot make them disagree. Read-only REPEATABLE READ never fails to
 * serialize. Only the page's documents are read, with the strict mapper; one that no longer reads
 * back costs its own item the preview and is logged, not the page.
 */
@Service
class MyTacticService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun page(
        memberId: Long,
        page: Int,
    ): MyTacticListResponse {
        require(page >= 1) { "page $page" }
        val mine = TACTICS.AUTHOR_ID.eq(memberId)
        val total = dsl.fetchCount(TACTICS, mine)
        val records =
            dsl
                .select(
                    listOf(
                        TACTICS.PUBLIC_ID,
                        TACTICS.TITLE,
                        TACTICS.BOSS_KEY,
                        BOSSES.NAME,
                        TACTICS.CONTENT,
                        TACTICS.DIFFICULTY,
                        TACTICS.VISIBILITY,
                        TACTICS.HIDDEN_AT,
                        TACTICS.DRAFT_SAVED_AT,
                        TACTICS.CREATED_AT,
                        TACTICS.UPDATED_AT,
                        TACTICS.TERRAIN,
                        TACTICS.ARMOR_TYPE,
                        TACTICS.SCORE,
                        TACTICS.DOCUMENT,
                        BOSSES.BANNER_KEY,
                        BOSSES.BANNER_TAKEN_DOWN,
                        BOSSES.BANNER_FACE_X,
                        BOSSES.BANNER_FACE_Y,
                        BOSSES.INSANE_KEY,
                        BOSSES.INSANE_TAKEN_DOWN,
                        BOSSES.INSANE_FACE_X,
                        BOSSES.INSANE_FACE_Y,
                        BOSSES.INSANE_SCALE,
                        BOSSES.BANNER_SCALE,
                        BOSS_LOBBY_BACKGROUNDS.STORAGE_KEY,
                        BOSS_LOBBY_BACKGROUNDS.TAKEN_DOWN,
                    ),
                ).from(TACTICS)
                // tactics.boss_key references bosses: there is always one.
                .join(BOSSES)
                .on(BOSSES.KEY.eq(TACTICS.BOSS_KEY))
                .leftJoin(BOSS_LOBBY_BACKGROUNDS)
                .on(BOSS_LOBBY_BACKGROUNDS.BOSS_KEY.eq(TACTICS.BOSS_KEY))
                .and(BOSS_LOBBY_BACKGROUNDS.TERRAIN.eq(TACTICS.TERRAIN))
                .where(mine)
                .orderBy(TACTICS.CREATED_AT.desc(), TACTICS.ID.desc())
                .limit(PAGE_SIZE)
                // A Long: a large page number must not overflow into an earlier page.
                .offset((page - 1).toLong() * PAGE_SIZE)
                .fetch()
        // A takedown flag on a prefix hides every picture under it, as GET /bosses does for the banners.
        val takenDown = if (records.isEmpty()) emptySet() else AssetTakedown.takenDownOf(dsl, PICTURE_PREFIXES)
        val documents = records.map { readDocument(it) }
        val previews = documents.map { previewOf(it) }
        val students = dsl.tacticStudents(previews.flatMap { p -> p.members.map { it.studentId } }.toSet(), assets)
        val items =
            records.mapIndexed { index, r ->
                val preview = previews[index]
                val ownStudents = preview.members.map { it.studentId }.toSet()
                val difficulty = code(r.get(TACTICS.DIFFICULTY), { Difficulty.fromCode(it) })
                MyTacticItem(
                    publicId = r.get(TACTICS.PUBLIC_ID)!!,
                    title = r.get(TACTICS.TITLE)!!,
                    boss = bossOf(r, difficulty, takenDown),
                    content = code(r.get(TACTICS.CONTENT), { Content.fromCode(it) }),
                    difficulty = difficulty,
                    terrain = code(r.get(TACTICS.TERRAIN), { Terrain.fromCode(it) }),
                    armorType = code(r.get(TACTICS.ARMOR_TYPE), { ArmorType.fromCode(it) }),
                    visibility = code(r.get(TACTICS.VISIBILITY), { Visibility.fromCode(it) }),
                    hidden = r.get(TACTICS.HIDDEN_AT) != null,
                    // tactics_draft_pair_check: the draft and its time are set together.
                    hasDraft = r.get(TACTICS.DRAFT_SAVED_AT) != null,
                    createdAt = r.get(TACTICS.CREATED_AT)!!.toInstant(),
                    updatedAt = r.get(TACTICS.UPDATED_AT)!!.toInstant(),
                    partyCount = documents[index]?.parties?.size ?: 0,
                    score = r.get(TACTICS.SCORE),
                    preview = preview,
                    students = students.filter { it.id in ownStudents },
                )
            }
        return MyTacticListResponse(
            items = items,
            page = page,
            totalPages = (total + PAGE_SIZE - 1) / PAGE_SIZE,
            totalCount = total,
        )
    }

    /**
     * The boss with the card's pictures: the Insane illustration for the top three difficulties when
     * the boss has one that is shown, else the banner; the lobby background of the tactic's terrain.
     * A picture is shown when it has a key and neither its row nor its prefix is taken down.
     */
    private fun bossOf(
        r: Record,
        difficulty: Difficulty,
        takenDown: Set<String>,
    ): MyTacticBoss {
        fun shown(
            key: String?,
            rowTakenDown: Boolean?,
            prefix: String,
        ): String? = if (rowTakenDown == true || prefix in takenDown) null else assets.urlOf(key)

        fun face(
            x: Short?,
            y: Short?,
            scale: BigDecimal?,
        ): PortraitFace =
            if (x == null || y == null) {
                PortraitFace.CENTER
            } else {
                PortraitFace(x.toInt(), y.toInt(), scale?.toDouble() ?: 1.0)
            }

        val insane =
            shown(r.get(BOSSES.INSANE_KEY), r.get(BOSSES.INSANE_TAKEN_DOWN), AssetPrefixes.BOSS_INSANE)
                ?.takeIf { difficulty in INSANE_ART_DIFFICULTIES }
        val banner = shown(r.get(BOSSES.BANNER_KEY), r.get(BOSSES.BANNER_TAKEN_DOWN), AssetPrefixes.BOSS_BANNER)
        val (portrait, portraitFace) =
            when {
                insane != null -> {
                    insane to
                        face(r.get(BOSSES.INSANE_FACE_X), r.get(BOSSES.INSANE_FACE_Y), r.get(BOSSES.INSANE_SCALE))
                }

                banner != null -> {
                    banner to
                        face(r.get(BOSSES.BANNER_FACE_X), r.get(BOSSES.BANNER_FACE_Y), r.get(BOSSES.BANNER_SCALE))
                }

                else -> {
                    null to PortraitFace.CENTER
                }
            }
        return MyTacticBoss(
            key = r.get(TACTICS.BOSS_KEY)!!,
            name = r.get(BOSSES.NAME)!!,
            portraitUrl = portrait,
            lobbyBgUrl =
                shown(
                    r.get(BOSS_LOBBY_BACKGROUNDS.STORAGE_KEY),
                    r.get(BOSS_LOBBY_BACKGROUNDS.TAKEN_DOWN),
                    AssetPrefixes.BOSS_LOBBY_BG,
                ),
            portraitFace = portraitFace,
        )
    }

    /**
     * The saved document, or null when it no longer reads back. Only what [StoredTacticJson] lets
     * out is logged: the tactic, the kind of the error and its masked path.
     */
    private fun readDocument(r: Record): TacticDocument? =
        try {
            StoredTacticJson.readDocument(r.get(TACTICS.DOCUMENT)!!.data(), r.get(TACTICS.PUBLIC_ID)!!)
        } catch (error: UnreadableStoredJsonException) {
            log.warn("{}; its My tactics preview is left empty", error.message)
            null
        }

    /** Party 1's filled slots in slot order and its start skill order; empty without a party. */
    private fun previewOf(document: TacticDocument?): MyTacticPreview {
        val party = document?.parties?.firstOrNull() ?: return MyTacticPreview(emptyList(), emptyList())
        return MyTacticPreview(
            members =
                party.members
                    .sortedBy { it.slot.ordinal }
                    .map { MyTacticPreviewMember(it.slot.ordinal + 1, it.studentId, it.assist) },
            startSkills = party.startSkills,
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

        /** The difficulties whose card shows the Insane illustration (spec 11.1; LUNATIC assumed, 14). */
        val INSANE_ART_DIFFICULTIES = setOf(Difficulty.INSANE, Difficulty.TORMENT, Difficulty.LUNATIC)

        private val PICTURE_PREFIXES =
            listOf(AssetPrefixes.BOSS_BANNER, AssetPrefixes.BOSS_INSANE, AssetPrefixes.BOSS_LOBBY_BG)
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
 * The `page` parameter of the member's lists (`GET /me/tactics`), read as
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
