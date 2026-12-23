package mollu.archive.tactic

import com.fasterxml.jackson.annotation.JsonInclude
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.AttackType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.StudentExTag
import mollu.archive.basedata.TacticRole
import mollu.archive.basedata.Terrain
import mollu.archive.picture.CardPictures
import mollu.archive.tactic.document.TacticDocument
import tools.jackson.databind.JsonNode
import java.time.Instant

// Request and response bodies of the tactic API (plan step 6, section 7). Like the document
// types they have no Kotlin default values, so OpenAPI's `required` matches what the server
// accepts. Their own nulls are written as null; only the document leaves its nulls out.

/**
 * Marks the bodies that the strict [mollu.archive.tactic.document.TacticJson.mapper] reads and
 * writes over HTTP, registered for this type on the JSON converter (plan step 6, section 4). The
 * error body [TacticProblem] must not carry it: the strict mapper is registered for
 * application/json only, and problem+json would then find no converter.
 */
interface TacticJsonBody

/** Shared by the save request, the edit response and the read response. */
data class TacticContent(
    val title: String,
    val description: String,
    val bossKey: String,
    val content: Content,
    val terrain: Terrain,
    val armorType: ArmorType,
    val difficulty: Difficulty,
    /** `seasons.id` of the row that represents the merged season (spec 6.5-6). */
    val seasonId: Long?,
    val videoUrl: String?,
    /** Free text such as "4006+" (spec 6.5): shown as written, feeds no statistics. */
    val score: String?,
    /** Free text, like [score]. */
    val clearTime: String?,
    val document: TacticDocument,
)

/** The boss conditions are fixed when a tactic is made (spec 6.5). */
data class CreateTacticRequest(
    val bossKey: String,
    val content: Content,
    val terrain: Terrain,
    val armorType: ArmorType,
    val difficulty: Difficulty,
    /**
     * The name typed on the 보스 정보 screen (spec 8). Missing, null or blank: the server names it
     * "{boss name} 택틱".
     */
    val title: String?,
) : TacticJsonBody

data class CreateTacticResponse(
    val publicId: String,
    val revision: Long,
) : TacticJsonBody

/**
 * `POST /tactics/{publicId}/fork`: the copy, as a create answers it, and how many card pictures were
 * left out because they would pass the member's quota (spec 6.3, 6.5; Step 14b).
 */
data class ForkTacticResponse(
    val publicId: String,
    val revision: Long,
    val droppedPictures: Int,
) : TacticJsonBody

/**
 * The whole content again; a save never reads the stored draft and empties it. An empty or
 * whitespace-only title is stored as "{boss name} 택틱" of the boss in this same body, and a save
 * that changes the boss renames the old boss's temporary name to the new boss's (spec 8). Any
 * other title is stored as sent. A draft is the screen's own and is kept as sent.
 */
data class SaveTacticRequest(
    /** The revision the screen read. Another one is a 409. */
    val revision: Long,
    val tactic: TacticContent,
) : TacticJsonBody

data class SaveTacticResponse(
    val revision: Long,
    val updatedAt: Instant,
    /**
     * The title as stored, so the screen can show what was saved: the one sent, or the temporary
     * name "{boss name} 택틱" of this save's boss when the one sent was empty, only whitespace, or
     * the old boss's temporary name in a save that changed the boss (spec 8).
     */
    val title: String,
    /**
     * The card pictures this save dropped from the stored document because they are removed (an
     * upload the worker gave up on, an admin removal, or one an earlier save deleted that an undo
     * brought back; plan 3.1), in document order. The screen takes them off its cards. Empty when
     * none were dropped.
     */
    val droppedPictureIds: List<String>,
) : TacticJsonBody

/** The draft is the screen's to shape (step 9); the server keeps it as a JSON object. */
data class SaveDraftRequest(
    val revision: Long,
    /** A JSON object, described as one by JsonObjectOpenApiCustomizer. */
    val draft: JsonNode,
) : TacticJsonBody

data class SaveDraftResponse(
    val revision: Long,
    val draftSavedAt: Instant,
) : TacticJsonBody

/** `DELETE /tactics/{publicId}/draft`: the revision after it, raised only when a draft was there. */
data class DiscardDraftResponse(
    val revision: Long,
) : TacticJsonBody

/** `PATCH /tactics/{publicId}/visibility`. No revision: the change neither reads nor raises it. */
data class ChangeVisibilityRequest(
    val visibility: Visibility,
) : TacticJsonBody

data class VisibilityResponse(
    val visibility: Visibility,
    /** The first time the tactic was public, or null when it never was. */
    val publishedAt: Instant?,
) : TacticJsonBody

/** `GET /tactics/{publicId}`: no revision and no draft. */
data class TacticResponse(
    val publicId: String,
    val author: TacticAuthor,
    /** The viewer wrote it. */
    val mine: Boolean,
    val visibility: Visibility,
    /** Only ever true for the author and the admins; anyone else gets a 404. */
    val hidden: Boolean,
    /** Why an admin hid it, verbatim (spec 11.4, design 59.3). Left out when not hidden. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    val hiddenReason: String? = null,
    /**
     * The admin's card picture removals the author is told about (spec 11.4, design standard 60), for
     * the author and the admins only; left out for anyone else.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    val pictureRemovals: List<CardPictures.PictureRemoval>? = null,
    val isFork: Boolean,
    /**
     * Null when the tactic is no fork. Otherwise the link to its original, with the original's ID
     * and title only when the viewer may follow it (plan step 11, section 6.2).
     */
    val forkedFrom: TacticForkedFrom?,
    /** Counted when read (plan step 11, section 6.3). */
    val likeCount: Int,
    /** The viewer likes it. Always false for a visitor. */
    val liked: Boolean,
    val tactic: TacticContent,
    /** The gimmicks the document points at, switched off ones included. */
    val gimmicks: List<TacticGimmick>,
    /** The EX step tags the document's `ex` blocks name, switched-off ones included. */
    val exTags: List<StudentExTag>,
    /** The tactic's boss: name and armor types for the read screen (spec 5: sub armor shown). */
    val boss: TacticBoss,
    /** The season tag's display numbers, or null without one. */
    val season: TacticSeason?,
    /**
     * Every student the document points at (members, start skills, blocks, targets), in id order,
     * each once. Students gone from the source are included: an old tactic keeps their names.
     */
    val students: List<TacticStudent>,
    /**
     * The card pictures the document names, by ID (spec 6.3 side map). A removed picture is not in it:
     * the card counts as having none.
     */
    val pictures: Map<String, TacticPicture>,
    val createdAt: Instant,
    val updatedAt: Instant,
    /** The first time the tactic was public, or null when it never was. */
    val publishedAt: Instant?,
) : TacticJsonBody

/**
 * A fork's original (spec 4.1). `{"available": false}` without the other two when the original is
 * gone (`forked_from_id` emptied by its delete) or the viewer may not follow it: then nothing of
 * it, not even its ID, leaves the server ([TacticRules.originalShown]). The empty members are left
 * out, as the plan writes the shape.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class TacticForkedFrom(
    val available: Boolean,
    /** Only when [available]. */
    val publicId: String?,
    /** Only when [available]. */
    val title: String?,
)

/** `PUT` and `DELETE /tactics/{publicId}/like`: the viewer's like and the count after it. */
data class LikeResponse(
    val liked: Boolean,
    val likeCount: Int,
) : TacticJsonBody

/** `GET /tactics/{publicId}/edit`, for the author: revision, content and draft from one row. */
data class TacticEditResponse(
    val publicId: String,
    val revision: Long,
    val visibility: Visibility,
    val hidden: Boolean,
    /** Why an admin hid it, verbatim (spec 11.4). Left out when not hidden. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    val hiddenReason: String? = null,
    /**
     * The admin's card picture removals the author is told about (spec 11.4, design standard 60), for
     * the author and the admins only; left out for anyone else.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    val pictureRemovals: List<CardPictures.PictureRemoval>? = null,
    val tactic: TacticContent,
    /** When the content was last saved: the edit bar shows it while nothing is unsaved. */
    val updatedAt: Instant,
    /**
     * The EX step tags the saved document's `ex` blocks name, switched-off ones included: the
     * palette (`GET /students`) has only the enabled ones. Not those of the draft.
     */
    val exTags: List<StudentExTag>,
    /**
     * The card pictures the saved document or the draft names, by ID (spec 6.3 side map), pending
     * ones included. A removed picture is not in it.
     */
    val pictures: Map<String, TacticPicture>,
    /** A JSON object, described as one by JsonObjectOpenApiCustomizer. Null: no draft. */
    val draft: JsonNode?,
    val draftSavedAt: Instant?,
) : TacticJsonBody

/** A card picture of the side map `pictures` (spec 6.3, 8), as the upload answers it without the ID. */
data class TacticPicture(
    val url: String,
    val thumbUrl: String,
    val width: Int,
    val height: Int,
    /** False until the worker has put the files in the asset store. */
    val stored: Boolean,
)

@JsonInclude(JsonInclude.Include.NON_NULL)
data class TacticAuthor(
    /** As stored: without the screen's " 선생님". */
    val displayName: String,
    /**
     * The author's member ID, for an admin's 작성자 글쓰기 정지 on the read screen (design 66.6);
     * left out for anyone else and on lists.
     */
    val id: Long? = null,
    /**
     * Whether the author is an admin, for the admin only: the read screen's admin row leaves out
     * 작성자 닉네임 초기화 then (design 75.1). Left out for anyone else and on lists.
     */
    val admin: Boolean? = null,
)

data class TacticGimmick(
    val id: Long,
    val name: String,
    val playerAction: Boolean,
    /** The screen draws an arrow before the block (spec 6.2). */
    val arrowBefore: Boolean,
    /** Its block may name one student of the party (퇴각, spec 6.2, 6.3). */
    val studentTarget: Boolean,
)

/**
 * The boss row of `tactics.boss_key`, with the board card's pictures for the read screen head's art
 * band (spec 8, 2026-12-06, direction.md 5.10c): the same three fields, by the same rules, as the
 * boss of a list item ([MyTacticBoss], [TacticCards.bossOf]).
 */
data class TacticBoss(
    val key: String,
    val name: String,
    val armorType: ArmorType,
    val subArmorType: ArmorType?,
    /** As [MyTacticBoss.portraitUrl]: the picture for the tactic's difficulty; null without one. */
    val portraitUrl: String?,
    /** As [MyTacticBoss.lobbyBgUrl]: the lobby background of the tactic's terrain; null without one. */
    val lobbyBgUrl: String?,
    /** As [MyTacticBoss.portraitFace]: 50, 50 and 1 when the picture has none or there is none. */
    val portraitFace: PortraitFace,
    /** As [MyTacticBoss.attackType]: for the tactic's difficulty; null when unknown. */
    val attackType: BossAttackType?,
)

/** The merged season of `tactics.season_id` (spec 5 "시즌"). The screen shows "S91 (일본 S94)". */
data class TacticSeason(
    val id: Long,
    /** The Japanese season's display number, as `GET /seasons` gives it; null without one. */
    val jpDisplay: String?,
    /** The global season's display number; null when it has not come yet. */
    val globalDisplay: String?,
)

/** A student row the document points at. */
data class TacticStudent(
    val id: Int,
    val name: String,
    /** Tells apart students with the same name (spec 6.2). */
    val tacticRole: TacticRole?,
    /** As in `GET /students`: null without an image key, and the screen shows the name. */
    val imageUrl: String?,
    /** As in `GET /students`: 1 or 2 for a student with two forms, null without one. */
    val formNo: Int?,
    /** As in `GET /students`: the formation card's ground and band take its color (plan 3.2b). */
    val attackType: AttackType,
    /** As in `GET /students`: 퍼펙트 적용 shows the unique item's tier only for a student with one. */
    val hasUniqueItem: Boolean,
)
