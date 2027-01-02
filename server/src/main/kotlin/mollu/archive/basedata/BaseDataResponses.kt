package mollu.archive.basedata

import com.fasterxml.jackson.annotation.JsonUnwrapped
import mollu.archive.basedata.images.PortraitBox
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
     * 출시일 (spec 8): the stored Korean release date, else the KST date of the start of the earliest
     * started recruitment banner with the student as a pickup; null without either.
     */
    val releasedOn: LocalDate?,
    /**
     * A 예정 student's (releasedGlobal false) first run in Japan, the KST day (학생부 최신순,
     * direction.md 68.1): the earliest Japanese first pickup naming it, or the Japanese start of the
     * first run of the event that gives it away. Null for a student out in Korea and without either.
     */
    val jpReleasedOn: LocalDate?,
    /** The initial ★ (spec 6.2 `star_grade`, 1–3): 내 모집 기록's ★3 picker. Null until the import has it. */
    val starGrade: Int?,
    /** SchaleDB `School` code (학생부's 학교 filter; the screen maps it to the short name). Null until the import has it. */
    val school: String?,
    /** SchaleDB `WeaponType` (`SG` … `FT`). Null until the import has it. */
    val weaponType: String?,
    /** The three terrain aptitudes; null until the import has all three. */
    val terrain: TerrainAptitudes?,
    /** 획득 유형 (spec 6.2 `recruit_kind`). Null until the import has it. */
    val recruitKind: RecruitKind?,
)

/** A student's aptitude per terrain (SchaleDB `*BattleAdaptation` 0–5 as `d` … `ss`). */
data class TerrainAptitudes(
    val street: TerrainAptitude,
    val outdoor: TerrainAptitude,
    val indoor: TerrainAptitude,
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
     * The opaque bounding box of the full-body picture in its pixels (`x`, `y` the top-left corner,
     * `w`, `h` the size): every pixel with alpha above 24 of 255 lies inside. `centerX` is the
     * horizontal mass center of those pixels. All in edge coordinates (pixel i spans i to i + 1), so
     * a symmetric shape has `centerX` = `x + w / 2`, rounded. Null whenever
     * [portraitUrl] is, and while it is not measured yet.
     */
    val portraitBox: PortraitBox?,
    /**
     * The enabled aliases without a space, by source (file, rule, schaledb), then in Korean order
     * (spec 8). Empty when there are none.
     */
    val shortAliases: List<String>,
    /** The school emblem (`detail_pictures` kind `school`); null without one or taken down. */
    val schoolEmblemUrl: String?,
    /** SchaleDB `Club` code, as stored; null until the import has it. */
    val club: String?,
    /** The Korean name of [club]; null when the code has no name. */
    val clubName: String?,
    /**
     * The family name (`students.family_name`), for the detail heading only: the screen joins it with
     * the name. Null when the student has none or until the import has it.
     */
    val familyName: String?,
    /** Null until the import has the detail. */
    val profile: StudentProfileResponse?,
    /** The student's costumes (`FavorAlts`) in SchaleDB's order; a costume we do not list is left out. */
    val alts: List<StudentAltResponse>,
    /** The base numbers the stat calculator reads; null until the import has the detail. */
    val stats: StudentStats?,
    /** Null without a 고유 무기 or until the import has the detail. */
    val weapon: StudentWeaponResponse?,
    /** The three equipment slots; empty until the import has the detail. */
    val equipment: List<EquipmentSlotResponse>,
    /** Null without an 애용품 or until the import has the detail. */
    val gear: StudentGearResponse?,
    /** In the order 일반 공격, EX, 기본 (+), 강화 (+), 서브; empty until the import has the detail. */
    val skills: List<StudentSkillResponse>,
    /** Empty until the import has the detail. */
    val favoriteGifts: List<FavoriteGiftResponse>,
)

// In the detail blocks below, a game text field is null while its kind is taken down
// (`game_text_hidden`, plan A7), and a picture URL is null without a picture, while its row is
// taken down, or while `assets_taken_down` covers its key; the numbers always stay.

data class StudentProfileResponse(
    val schoolYear: String?,
    val age: String?,
    val height: String?,
    val birthday: String?,
    val voiceActor: String?,
    val designer: String?,
    val illustrator: String?,
    /** Game text (`profile`). */
    val hobby: String?,
    /** Game text (`profile`). */
    val intro: String?,
)

/** A costume of the student, made like the list item's `id`, `name` and `imageUrl`. */
data class StudentAltResponse(
    val id: Int,
    val name: String,
    val imageUrl: String?,
)

data class StudentWeaponResponse(
    /** SchaleDB `WeaponType` (`SG` … `FT`). */
    val type: String?,
    /** Game text (`weapon`). */
    val name: String?,
    /** Game text (`weapon`). */
    val description: String?,
    val imageUrl: String?,
    /** The terrain the weapon raises at ★3, and by how much. */
    val adaptationTerrain: Terrain?,
    val adaptationValue: Int?,
    val attack1: Int?,
    val attack100: Int?,
    val maxHp1: Int?,
    val maxHp100: Int?,
    val heal1: Int?,
    val heal100: Int?,
    /** `StatLevelUpType`, as SchaleDB writes it (`Standard`, `LateBloom`, `Premature`). */
    val levelUpType: String?,
)

data class EquipmentSlotResponse(
    /** SchaleDB's category, e.g. `Shoes`. */
    val category: String,
    /** T1 upward; empty when the equipment file has never been read. */
    val tiers: List<EquipmentTierResponse>,
)

data class EquipmentTierResponse(
    val tier: Int,
    /** Game text (`equipment`). */
    val name: String?,
    val iconUrl: String?,
    val maxLevel: Int?,
    val statTypes: List<String>,
    /** Per stat of [statTypes], the value at level 1 and at [maxLevel]. */
    val statValues: List<List<Int>>,
)

data class StudentGearResponse(
    /** Game text (`gear`). */
    val name: String?,
    val iconUrl: String?,
    val releasedJp: Boolean,
    val releasedGlobal: Boolean,
    val statTypes: List<String>,
    /** Per stat of [statTypes], one value per tier (T1, T2). */
    val statValues: List<List<Int>>,
    /** The bond rank each tier needs. */
    val bondRanks: List<Int>,
)

data class StudentSkillResponse(
    val kind: SkillKind,
    /** Game text (`skills`). */
    val name: String?,
    /** Game text (`skills`), with SchaleDB's `<?n>` and `<b:…>` marks. */
    val description: String?,
    /** Game text (`skills`): per `<?n>`, one text per level; null while taken down. */
    val parameters: List<List<String>>?,
    /** EX cost per level; empty for the others. */
    val cost: List<Int>,
    val range: Int?,
    val iconUrl: String?,
)

data class FavoriteGiftResponse(
    val id: Int,
    /** Game text (`gifts`). */
    val name: String?,
    val iconUrl: String?,
    val grade: GiftGrade,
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
     * The battle time limit per difficulty in seconds, index 0 = Normal (SchaleDB `BattleDuration`,
     * spec 8; the 시즌·보스 정보 boss page, design standard 88.3); empty when the import has none.
     */
    val battleSeconds: List<Int>,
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
    /**
     * The tall picture of the boss page's head card (spec 8, 11.1 "Boss page tall pictures"); null
     * without one or taken down (the row or `bosses/portrait/`): the page then shows the banner.
     */
    val portraitUrl: String?,
    /** The lobby backgrounds that are shown, one per terrain at most. */
    val lobbyBackgrounds: List<BossLobbyBackground>,
    /**
     * The 능력치 block's numbers (spec 4.1; design standard 88.11): the difficulties the boss has,
     * NORMAL first; empty without stats.
     */
    val stats: List<BossDifficultyStats>,
)

data class BossDifficultyStats(
    val difficulty: Difficulty,
    /** The boss's level on this difficulty, a fixed table (spec 11.2 "Enemy stats from SchaleDB"). */
    val level: Int,
    /** The raid's enemies of rank `Boss`, in SchaleDB's list order; 시로&쿠로 has two (시로 first). */
    val enemies: List<BossEnemyStats>,
)

/** One boss enemy's numbers at the difficulty's level. */
data class BossEnemyStats(
    /**
     * The enemy's Korean name, game text (spec 11.1 "Exception: enemy names"): only where the boss has
     * several enemies on some difficulty; null otherwise, after a takedown, or before the next import.
     */
    val name: String?,
    /** Only where the difficulty's enemies are alternatives by terrain (페로로지라 INSANE); else null. */
    val terrain: Terrain?,
    val hp: Long,
    val attack: Long,
    val defense: Long,
    /** 체력 줄 수 (boss info plan 5); null where none is known. */
    val hpBars: BossHpBars?,
    /** 상세 능력치 and 그로기 (boss info plan 4); null until the import has them. */
    val details: BossEnemyDetails?,
)

/** A count of HP bars and where it comes from. */
data class BossHpBars(
    val count: Long,
    val source: HpBarSource,
)

/**
 * The other stats as SchaleDB gives them, at the difficulty's level where they grow with it. The
 * rates and [damagedRatio] are per 10,000 (10,000 is 100%), [groggyTime] is in milliseconds.
 */
data class BossEnemyDetails(
    /** 치유력 */
    val healPower: Long,
    /** 방어 관통 */
    val defensePenetration: Long,
    /** 명중 수치 */
    val accuracy: Long,
    /** 회피 수치 */
    val dodge: Long,
    /** 치명 수치 */
    val critical: Long,
    /** 치명 저항력 */
    val criticalResist: Long,
    /** 치명 대미지 */
    val criticalDamageRate: Long,
    /** 치명 대미지 저항률 */
    val criticalDamageResistRate: Long,
    /** 안정 수치 */
    val stability: Long,
    /** 일반공격 사거리 */
    val range: Long,
    /** 받는 대미지량 */
    val damagedRatio: Long,
    /** 군중 제어 강화력 */
    val oppressionPower: Long,
    /** 군중 제어 저항력 */
    val oppressionResist: Long,
    /** 그로기 게이지 */
    val groggyGauge: Long,
    /** 그로기 지속시간 */
    val groggyTime: Long,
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
