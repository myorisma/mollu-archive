package mollu.archive.basedata

import com.fasterxml.jackson.annotation.JsonUnwrapped
import mollu.archive.tactic.PortraitFace
import java.time.Instant
import java.time.LocalDate

// Response types of the base data API (plan step 3, section 6). Code values are the Kotlin enums;
// they are written as their lowercase `code` (BaseDataCode).

data class StudentListResponse(
    /** By `id`, ascending. The screen sorts by name. */
    val students: List<StudentResponse>,
    /**
     * Some student has a [StudentResponse.releasedOn]: 내 학생 sorts 최신순 by default then, else 이름순
     * (my students plan 3).
     */
    val anyReleasedOn: Boolean,
)

data class StudentResponse(
    val id: Int,
    val name: String,
    val role: Role,
    val attackType: AttackType,
    val defenseType: ArmorType,
    /** Tells apart students with the same name. */
    val tacticRole: TacticRole?,
    val releasedJp: Boolean,
    val releasedGlobal: Boolean,
    /** Null until the image is copied to our storage (step 4); the screen then shows the name. */
    val imageUrl: String?,
    /**
     * The upper-body picture (내 학생's card, direction.md 67.2), as GET /home and GET /forecast send
     * it. Null until it is copied (`student-art`) or while it is taken down; the card then shows the
     * face icon.
     */
    val collectionUrl: String?,
    /** 1 or 2 for a student with two forms (plan step 8, section 3.6); null without one. */
    val formNo: Int?,
    /** The student has a unique item (애용품): a tactic may give it a `uniqueItemTier` (spec 6.5). */
    val hasUniqueItem: Boolean,
    /**
     * The other form of a student with two forms, by student ID; null without one. The two forms
     * count as one student in the composition rules (spec 6.5).
     */
    val linkedStudentId: Int?,
    /**
     * Other names the student picker finds the student by (spec 6.2 `student_aliases`, step 11f):
     * the enabled aliases, as written. Empty when there are none.
     */
    val aliases: List<String>,
    /**
     * The student's enabled EX step tags (spec 6.2 "EX 단계 태그", 8), in the admins' order.
     * Empty when there are none. Switched-off ones come only with the tactics that use them.
     */
    val exTags: List<StudentExTag>,
    /** SchaleDB `Position`; null until the import has it. */
    val position: Position?,
    /**
     * 출시일 (my students plan 3): the KST date of the start of the earliest started recruitment banner
     * with the student as a pickup; null without one (the permanent roster, or banners not loaded yet).
     */
    val releasedOn: LocalDate?,
    /** The initial ★ (spec 6.2 `star_grade`, 1–3): 내 모집 기록's ★3 picker. Null until the import has it. */
    val starGrade: Int?,
)

/** `GET /students/{id}` (Step 12 plan 3.1): every field of the list item, plus two. */
data class StudentDetailResponse(
    @get:JsonUnwrapped
    val student: StudentResponse,
    /**
     * The full-body picture (the student detail), made like [StudentResponse.collectionUrl]. Null
     * until it is copied (`student-art`) or while `students/portrait/` is taken down.
     */
    val portraitUrl: String?,
    /**
     * The enabled aliases without a space, by source (file, rule, schaledb), then in Korean order
     * (spec 8). Empty when there are none.
     */
    val shortAliases: List<String>,
)

data class BossListResponse(
    /** By SchaleDB ID, ascending; bosses entered by hand (no SchaleDB ID) last, by `key`. */
    val bosses: List<BossResponse>,
)

data class BossResponse(
    val key: String,
    val name: String,
    val supportsTotalAssault: Boolean,
    val supportsGrandAssault: Boolean,
    val armorType: ArmorType,
    val subArmorType: ArmorType?,
    /** In the order street, outdoor, indoor. */
    val terrains: List<Terrain>,
    /** Null when the boss is not released in that region. */
    val maxDifficultyJp: Difficulty?,
    val maxDifficultyGlobal: Difficulty?,
    /** The attack type below Insane (spec 5 "공격 타입 (boss)"); null when unknown. */
    val attackType: BossAttackType?,
    /** The attack type from Insane up; null when unknown. */
    val attackTypeInsane: BossAttackType?,
    /**
     * The address of the boss banner (step 11e, spec 7), made like a student's `imageUrl`. Null when
     * the banner is not in the store, or taken down (the boss's flag, or a takedown flag on
     * `bosses/banner/`): the screen then shows the name alone.
     */
    val bannerUrl: String?,
    /** The face point and scale of the banner (spec 11.1); 50, 50 and 1 without one. */
    val bannerFace: PortraitFace,
    /**
     * The Insane illustration, drawn instead of the banner for INSANE, TORMENT and LUNATIC as on the
     * read screen; null without one or taken down, as [bannerUrl]. With the faces and the lobby
     * backgrounds, the editor's preview draws the read screen's band with no request of its own.
     */
    val insaneUrl: String?,
    val insaneFace: PortraitFace,
    /** The lobby backgrounds that are shown, one per terrain at most. */
    val lobbyBackgrounds: List<BossLobbyBackground>,
)

data class BossLobbyBackground(
    val terrain: Terrain,
    val url: String,
)

data class SeasonListResponse(
    /** By start (the Japanese one when there is one), newest first; then by `id`, descending. */
    val seasons: List<SeasonResponse>,
)

/**
 * One merged season (spec 5 "시즌"): a Japanese season and the global season that is the same,
 * or a season of one region only. The screen shows "S91 (일본 S94)".
 */
data class SeasonResponse(
    /**
     * The row that represents the merged season: the Japanese one, else the global one. A tactic's
     * season tag points at it.
     */
    val id: Long,
    val content: Content,
    /** The Japanese season; null when there is none (an early global season). */
    val jp: SeasonRunResponse?,
    /** The global season; null when it has not come yet. */
    val global: SeasonRunResponse?,
    val bossKey: String,
    val terrain: Terrain,
    /**
     * Grand assault: the armor types and how far each one opens, as the representing row has them.
     * Empty for total assault.
     */
    val armorTypes: List<SeasonArmorTypeResponse>,
)

/** A merged season in one region's schedule. */
data class SeasonRunResponse(
    /** The season number as the game shows it: "94" or "BETA". Not unique. */
    val display: String,
    val startsAt: Instant,
    /** Null when the source has no end yet (SchaleDB's "no end" close, as in the forecast). */
    val endsAt: Instant?,
)

data class SeasonArmorTypeResponse(
    val armorType: ArmorType,
    val openDifficulty: Difficulty,
)
