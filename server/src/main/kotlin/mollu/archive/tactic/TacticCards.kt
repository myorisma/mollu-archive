package mollu.archive.tactic

import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_LOBBY_BACKGROUNDS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_LIKES
import mollu.archive.tactic.document.TacticDocument
import org.jooq.Condition
import org.jooq.DSLContext
import org.jooq.Field
import org.jooq.Record
import org.jooq.impl.DSL
import org.slf4j.Logger

/**
 * What the in-game difficulty card (spec 7, direction.md 5.8 "내 택틱" v7) reads besides the
 * tactic's own columns, shared by My tactics ([MyTacticService]) and the tactic list
 * ([TacticListItems], 2026-12-05, direction.md 5.9): the boss pictures for the difficulty and the
 * terrain, the party 1 preview of the saved document, and the like mark's count and whether the
 * viewer liked the tactic (2026-12-05, direction.md 5.8, 5.9). Each is a column of the page's one
 * query, not a query per card.
 */
object TacticCards {
    /** The difficulties whose card shows the Insane illustration (spec 11.1; LUNATIC assumed, 14). */
    val INSANE_ART_DIFFICULTIES = setOf(Difficulty.INSANE, Difficulty.TORMENT, Difficulty.LUNATIC)

    private val PICTURE_PREFIXES =
        listOf(AssetPrefixes.BOSS_BANNER, AssetPrefixes.BOSS_INSANE, AssetPrefixes.BOSS_LOBBY_BG)

    /**
     * The boss picture columns, from [BOSSES] and the left join of [BOSS_LOBBY_BACKGROUNDS], and the
     * boss's two attack types for [bossOf].
     */
    val pictureColumns: List<Field<*>> =
        listOf(
            BOSSES.BANNER_KEY,
            BOSSES.BANNER_TAKEN_DOWN,
            BOSSES.BANNER_FACE_X,
            BOSSES.BANNER_FACE_Y,
            BOSSES.BANNER_SCALE,
            BOSSES.INSANE_KEY,
            BOSSES.INSANE_TAKEN_DOWN,
            BOSSES.INSANE_FACE_X,
            BOSSES.INSANE_FACE_Y,
            BOSSES.INSANE_SCALE,
            BOSS_LOBBY_BACKGROUNDS.STORAGE_KEY,
            BOSS_LOBBY_BACKGROUNDS.TAKEN_DOWN,
            BOSSES.ATTACK_TYPE,
            BOSSES.ATTACK_TYPE_INSANE,
        )

    private const val LIKE_COUNT = "like_count"
    private const val LIKED = "liked"

    /**
     * The tactic's likes, counted for each row (plan step 11, section 6.3), on the cards and the
     * read response.
     */
    val likeCount: Field<Int?> =
        DSL
            .field(DSL.selectCount().from(TACTIC_LIKES).where(TACTIC_LIKES.TACTIC_ID.eq(TACTICS.ID)))
            .`as`(LIKE_COUNT)

    /**
     * Whether the member [memberId] liked the row's tactic, for the card's heart (spec 8, 2026-12-05).
     * A visitor (null) liked none: false, written into the SQL, so no lookup is made.
     */
    fun likedBy(memberId: Long?): Field<Boolean> =
        if (memberId == null) {
            DSL.inline(false).`as`(LIKED)
        } else {
            DSL
                .field(
                    DSL.exists(
                        DSL
                            .selectOne()
                            .from(TACTIC_LIKES)
                            .where(TACTIC_LIKES.TACTIC_ID.eq(TACTICS.ID), TACTIC_LIKES.USER_ID.eq(memberId)),
                    ),
                ).`as`(LIKED)
        }

    /** The values of [likeCount] and [likedBy] in a row that selected them. */
    fun likeCountOf(r: Record): Int = r.get(LIKE_COUNT, Int::class.java)

    fun likedOf(r: Record): Boolean = r.get(LIKED, Boolean::class.java)

    /** The condition of the left join of [BOSS_LOBBY_BACKGROUNDS]: the tactic's boss on its terrain. */
    val lobbyBackground: Condition =
        BOSS_LOBBY_BACKGROUNDS.BOSS_KEY
            .eq(TACTICS.BOSS_KEY)
            .and(BOSS_LOBBY_BACKGROUNDS.TERRAIN.eq(TACTICS.TERRAIN))

    /**
     * The asset prefixes taken down now. A takedown flag on a prefix hides every picture under it,
     * as `GET /bosses` does for the banners. No statement for an empty page.
     */
    fun takenDown(
        dsl: DSLContext,
        records: List<Record>,
    ): Set<String> = if (records.isEmpty()) emptySet() else AssetTakedown.takenDownOf(dsl, PICTURE_PREFIXES)

    /**
     * The boss with the card's pictures: the Insane illustration for the top three difficulties when
     * the boss has one that is shown, else the banner; the lobby background of the tactic's terrain.
     * A picture is shown when it has a key and neither its row nor its prefix is taken down. [r]
     * holds [TACTICS.BOSS_KEY], [BOSSES.NAME] and [pictureColumns].
     */
    fun bossOf(
        r: Record,
        difficulty: Difficulty,
        takenDown: Set<String>,
        assets: AssetsProperties,
    ): MyTacticBoss {
        fun shown(
            key: String?,
            rowTakenDown: Boolean?,
            prefix: String,
        ): String? = if (rowTakenDown == true || prefix in takenDown) null else assets.urlOf(key)

        val insane =
            shown(r.get(BOSSES.INSANE_KEY), r.get(BOSSES.INSANE_TAKEN_DOWN), AssetPrefixes.BOSS_INSANE)
                ?.takeIf { difficulty in INSANE_ART_DIFFICULTIES }
        val banner = shown(r.get(BOSSES.BANNER_KEY), r.get(BOSSES.BANNER_TAKEN_DOWN), AssetPrefixes.BOSS_BANNER)
        val (portrait, portraitFace) =
            when {
                insane != null -> {
                    insane to
                        PortraitFace.of(
                            r.get(BOSSES.INSANE_FACE_X),
                            r.get(BOSSES.INSANE_FACE_Y),
                            r.get(BOSSES.INSANE_SCALE),
                        )
                }

                banner != null -> {
                    banner to
                        PortraitFace.of(
                            r.get(BOSSES.BANNER_FACE_X),
                            r.get(BOSSES.BANNER_FACE_Y),
                            r.get(BOSSES.BANNER_SCALE),
                        )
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
            attackType =
                (
                    if (difficulty in
                        INSANE_ART_DIFFICULTIES
                    ) {
                        r.get(BOSSES.ATTACK_TYPE_INSANE)
                    } else {
                        r.get(BOSSES.ATTACK_TYPE)
                    }
                )?.let { BossAttackType.fromCode(it) },
        )
    }

    /** Party 1's filled slots in slot order and its start skill order; empty without a party. */
    fun previewOf(document: TacticDocument?): MyTacticPreview {
        val party = document?.parties?.firstOrNull() ?: return MyTacticPreview(emptyList(), emptyList())
        return MyTacticPreview(
            members =
                party.members
                    .sortedBy { it.slot.ordinal }
                    .map { MyTacticPreviewMember(it.slot.ordinal + 1, it.studentId, it.assist) },
            startSkills = party.startSkills,
        )
    }

    /** The parties of the saved document, empty ones too; 0 when it does not read back. */
    fun partyCountOf(document: TacticDocument?): Int = document?.parties?.size ?: 0
}

/**
 * What both card lists (My tactics and the tactic list) read from one row of their query: the
 * saved document and its party 1 preview, the codes, the boss with its pictures and the likes.
 * Each list builds its own item from it and adds its own fields.
 */
class TacticCardRow(
    val record: Record,
    takenDown: Set<String>,
    assets: AssetsProperties,
    log: Logger,
    /** What the log line says is left empty when the document no longer reads back. */
    previewName: String,
) {
    /**
     * Null when it no longer reads back. Only what [StoredTacticJson] lets out is logged: the
     * tactic, the kind of the error and its masked path. Jackson's message quotes the document.
     */
    val document: TacticDocument? =
        try {
            StoredTacticJson.readDocument(record.get(TACTICS.DOCUMENT)!!.data(), record.get(TACTICS.PUBLIC_ID)!!)
        } catch (error: UnreadableStoredJsonException) {
            log.warn("{}; its {} is left empty", error.message, previewName)
            null
        }
    val preview = TacticCards.previewOf(document)
    val studentIds = preview.members.map { it.studentId }.toSet()
    val difficulty = tacticCode(record.get(TACTICS.DIFFICULTY)) { Difficulty.fromCode(it) }
    val content = tacticCode(record.get(TACTICS.CONTENT)) { Content.fromCode(it) }
    val terrain = tacticCode(record.get(TACTICS.TERRAIN)) { Terrain.fromCode(it) }
    val armorType = tacticCode(record.get(TACTICS.ARMOR_TYPE)) { ArmorType.fromCode(it) }
    val boss = TacticCards.bossOf(record, difficulty, takenDown, assets)
    val partyCount = TacticCards.partyCountOf(document)
    val likeCount = TacticCards.likeCountOf(record)
    val liked = TacticCards.likedOf(record)

    /** The students of [all] that [preview] points at. */
    fun studentsOf(all: List<TacticStudent>): List<TacticStudent> = all.filter { it.id in studentIds }

    companion object {
        /** The rows of [records], with the students of all their previews read in one query. */
        fun of(
            dsl: DSLContext,
            assets: AssetsProperties,
            records: List<Record>,
            log: Logger,
            previewName: String,
        ): Pair<List<TacticCardRow>, List<TacticStudent>> {
            val takenDown = TacticCards.takenDown(dsl, records)
            val rows = records.map { TacticCardRow(it, takenDown, assets, log, previewName) }
            return rows to dsl.tacticStudents(rows.flatMap { it.studentIds }.toSet(), assets)
        }
    }
}

/** A code column's value. The column checks allow only known codes, so an unknown one is a broken database. */
internal fun <T> tacticCode(
    value: String?,
    fromCode: (String) -> T?,
): T = checkNotNull(value?.let(fromCode)) { "Unknown code in the tactics table: $value" }
