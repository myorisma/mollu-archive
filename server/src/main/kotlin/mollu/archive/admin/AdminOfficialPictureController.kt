package mollu.archive.admin

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.account.AccountError
import mollu.archive.account.AccountException
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.StoryPicture
import mollu.archive.jooq.tables.references.GAME_EVENTS
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_HOST_STOPS
import mollu.archive.jooq.tables.references.OFFICIAL_PICTURE_REQUESTS
import mollu.archive.officialpicture.OfficialPictureKind
import mollu.archive.officialpicture.OfficialPictureReason
import mollu.archive.officialpicture.OfficialPictureSources
import mollu.archive.officialpicture.OfficialPictureUploadStep
import mollu.archive.officialpicture.OfficialPicturesProperties
import mollu.archive.security.CurrentMember
import mollu.archive.security.SecurityConfig
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

data class OfficialPictureRequestBody(
    /** `coupon`, `key_art` or `main_chapter`. */
    val kind: String,
    /** Key art: the SchaleDB event ID; chapter art: the story picture name; coupon: none. */
    val target: String? = null,
    /** The picture file's address on the official image host. */
    val pictureUrl: String,
    /** The official notice, post or video the picture is in. */
    val pageUrl: String,
)

data class OfficialPictureRequestView(
    val id: Long,
    val kind: String,
    val target: String?,
    val pictureUrl: String,
    val pageUrl: String,
    /** `waiting`, `fetched`, `done` or `failed`. */
    val state: String,
    /** The reason of a failed request (`OfficialPictureReason`); null otherwise. */
    val reason: String?,
    /** The stored key of a done request. */
    val storageKey: String?,
    /** The stored picture's address, for a done request. */
    val imageUrl: String?,
    val createdAt: Instant,
)

data class OfficialPictureHostStopView(
    val host: String,
    /** 403 or 429. */
    val status: Int,
    val stoppedAt: Instant,
)

data class OfficialPictureListResponse(
    /** The newest requests first, at most 20. */
    val requests: List<OfficialPictureRequestView>,
    val hostStops: List<OfficialPictureHostStopView>,
)

/** One refused field: [reason] (`pageNotOfficial`, `pictureNotAllowed`, `invalidKind`, `invalidTarget`, `unknownEvent`, `takenDown`) at [path]. */
data class OfficialPictureError(
    val reason: String,
    /** A JSON Pointer into the body, "" for the request as a whole (`takenDown`). */
    val path: String,
)

/** A refused request: `code` `officialPictureRejected` with its one error. */
data class OfficialPictureProblem(
    val title: String,
    val status: Int,
    val detail: String,
    val code: String,
    val errors: List<OfficialPictureError>,
)

class OfficialPictureRejected(
    val reason: String,
    val path: String,
) : RuntimeException(reason)

/**
 * 공식 그림 받기 (official picture fetch plan, section 3): the admin gives a picture address and its
 * official page; the server checks their form, saves a waiting request and wakes the fetch step. It
 * fetches nothing itself and holds no AWS rights. The list shows each request's state and the hosts
 * stopped after a 403 or 429, which one call clears. Admins only, with CSRF on the writes.
 */
@RestController
@RequestMapping("/api/v1/admin/official-pictures")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@PreAuthorize("hasRole('${SecurityConfig.ADMIN}')")
class AdminOfficialPictureController(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val current: CurrentMember,
    private val properties: OfficialPicturesProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    @GetMapping
    @ApiResponse(
        responseCode = "200",
        description = "The newest 20 requests and the stopped hosts.",
        content = [MediaContent(schema = Schema(implementation = OfficialPictureListResponse::class))],
    )
    @Transactional(readOnly = true)
    fun listOfficialPictures(): OfficialPictureListResponse {
        val t = OFFICIAL_PICTURE_REQUESTS
        val s = OFFICIAL_PICTURE_HOST_STOPS
        return OfficialPictureListResponse(
            dsl
                .selectFrom(t)
                .orderBy(t.ID.desc())
                .limit(LIST_SIZE)
                .fetch()
                .map {
                    OfficialPictureRequestView(
                        it.id!!,
                        it.kind!!,
                        it.target,
                        it.pictureUrl!!,
                        it.pageUrl!!,
                        it.state!!,
                        it.reason,
                        it.storageKey,
                        it.storageKey?.let(assets::urlOf),
                        it.createdAt!!.toInstant(),
                    )
                },
            dsl.selectFrom(s).orderBy(s.HOST).fetch().map {
                OfficialPictureHostStopView(it.host!!, it.status!!, it.stoppedAt!!.toInstant())
            },
        )
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @ApiResponse(
        responseCode = "201",
        description = "Saved as waiting; the fetch step is woken. Nothing is fetched here.",
        content = [MediaContent(schema = Schema(implementation = OfficialPictureRequestView::class))],
    )
    @ApiResponse(
        responseCode = "400",
        description = "`code`: `officialPictureRejected`, with `reason`.",
        content = [
            MediaContent(
                mediaType = PROBLEM_JSON,
                schema = Schema(implementation = OfficialPictureProblem::class),
            ),
        ],
    )
    @ApiResponse(
        responseCode = "403",
        description = "`code`: `forbidden` (not the admin) or `csrf`.",
        content = [MediaContent(mediaType = PROBLEM_JSON, schema = Schema(implementation = ProblemDetail::class))],
    )
    @Transactional
    fun requestOfficialPicture(
        @RequestBody body: OfficialPictureRequestBody,
    ): OfficialPictureRequestView {
        val admin = current.id() ?: throw AccountException(AccountError.NOT_A_MEMBER)
        val kind = OfficialPictureKind.of(body.kind) ?: throw OfficialPictureRejected("invalidKind", "/kind")
        val target = targetOf(kind, body.target)
        OfficialPictureSources.problem(body.pictureUrl, body.pageUrl)?.let {
            val path = if (it == OfficialPictureReason.PAGE_NOT_OFFICIAL) "/pageUrl" else "/pictureUrl"
            throw OfficialPictureRejected(it.value, path)
        }
        if (OfficialPictureUploadStep.takenDown(dsl, kind, target)) {
            throw OfficialPictureRejected(OfficialPictureReason.TAKEN_DOWN.value, "")
        }
        val t = OFFICIAL_PICTURE_REQUESTS
        val row =
            dsl
                .insertInto(t)
                .set(t.KIND, kind.value)
                .set(t.TARGET, target)
                .set(t.PICTURE_URL, body.pictureUrl)
                .set(t.PICTURE_HOST, OfficialPictureSources.parse(body.pictureUrl)!!.host)
                .set(t.PAGE_URL, body.pageUrl)
                .set(t.REQUESTED_BY, admin)
                .set(t.CREATED_AT, DSL.currentOffsetDateTime())
                .returning()
                .fetchSingle()
        wake()
        return OfficialPictureRequestView(
            row.id!!,
            row.kind!!,
            row.target,
            row.pictureUrl!!,
            row.pageUrl!!,
            row.state!!,
            null,
            null,
            null,
            row.createdAt!!.toInstant(),
        )
    }

    @DeleteMapping("/host-stops")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @ApiResponse(responseCode = "204", description = "The host may be fetched again; its waiting requests go on.")
    @Transactional
    fun clearOfficialPictureHostStop(
        @RequestParam host: String,
    ) {
        dsl.deleteFrom(OFFICIAL_PICTURE_HOST_STOPS).where(OFFICIAL_PICTURE_HOST_STOPS.HOST.eq(host)).execute()
        wake()
    }

    /** The target as stored, or a refusal: none for a coupon, an event of game_events, a chapter picture name. */
    private fun targetOf(
        kind: OfficialPictureKind,
        target: String?,
    ): String? =
        when (kind) {
            OfficialPictureKind.COUPON -> {
                if (!target.isNullOrEmpty()) throw OfficialPictureRejected("invalidTarget", "/target")
                null
            }

            OfficialPictureKind.KEY_ART -> {
                val id =
                    target?.takeIf { EVENT_ID.matches(it) }?.toInt()
                        ?: throw OfficialPictureRejected("invalidTarget", "/target")
                if (!dsl.fetchExists(
                        GAME_EVENTS,
                        GAME_EVENTS.EVENT_ID.eq(id),
                    )
                ) {
                    throw OfficialPictureRejected("unknownEvent", "/target")
                }
                id.toString()
            }

            OfficialPictureKind.MAIN_CHAPTER -> {
                target?.takeIf { it.length <= StoryPicture.MAX_NAME && StoryPicture.NAME.matches(it) }
                    ?: throw OfficialPictureRejected("invalidTarget", "/target")
            }
        }

    /**
     * Touches the wake file the fetch unit's path unit watches (`mollu.official-pictures.wake-file`);
     * nothing when none is set (development and tests: the step is run by hand). A failure is logged
     * only: the request stays saved, and the next wake takes it.
     */
    private fun wake() {
        val file = properties.wakeFile?.takeIf { it.isNotBlank() } ?: return
        try {
            Files.writeString(Path.of(file), Instant.now().toString())
        } catch (e: IOException) {
            log.warn("The official picture fetch could not be woken: {}", e.javaClass.simpleName)
        }
    }

    @ExceptionHandler(OfficialPictureRejected::class)
    fun rejected(error: OfficialPictureRejected): ResponseEntity<OfficialPictureProblem> =
        ResponseEntity
            .badRequest()
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(
                OfficialPictureProblem(
                    "Bad Request",
                    HttpStatus.BAD_REQUEST.value(),
                    "The official picture request was refused.",
                    "officialPictureRejected",
                    listOf(OfficialPictureError(error.reason, error.path)),
                ),
            )

    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun unreadable(): ResponseEntity<OfficialPictureProblem> = rejected(OfficialPictureRejected("invalidKind", "/kind"))

    private companion object {
        const val PROBLEM_JSON = MediaType.APPLICATION_PROBLEM_JSON_VALUE
        const val LIST_SIZE = 20
        val EVENT_ID = Regex("^[1-9][0-9]{0,3}$")
    }
}
