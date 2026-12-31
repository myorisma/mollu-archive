package mollu.archive.picture

import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.jooq.tables.references.CARD_PICTURES
import mollu.archive.jooq.tables.references.MODERATION_ACTIONS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.AuthClock
import mollu.archive.tactic.TacticError
import mollu.archive.tactic.TacticException
import mollu.archive.tactic.TacticLimits
import mollu.archive.tactic.TacticPicture
import mollu.archive.tactic.TacticProblemCode
import mollu.archive.tactic.TacticReason
import mollu.archive.tactic.document.CardPictureRef
import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.TacticDocument
import org.jooq.Condition
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.jooq.impl.SQLDataType
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import tools.jackson.databind.JsonNode
import java.net.URI
import java.nio.file.Path
import java.security.SecureRandom
import java.time.Duration
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.HexFormat

/**
 * The card pictures of tactics (Step 14b, card pictures plan 3.1, 3.4, 7 and 9; spec 6.3, 6.5,
 * 6.6): the save checks and the attach, the side map of the read and edit answers, the removals of
 * a save, a tactic delete and a withdrawal, the copies of a fork, and the upload quotas.
 *
 * Every call runs in its caller's transaction. Rows change in it; the spool jobs (delete, copy) are
 * written after the commit, so the worker never deletes the objects of a row a rollback kept. A job
 * that is not written then (the process ends, the disk is full) is written again by the daily
 * cleanup: a delete job for a removed row whose objects are still there a day after its removal, a
 * copy job for a copy not stored 30 minutes after the fork.
 *
 * With a local asset store (development and tests) the objects change at once as well, as the
 * upload writes them at once ([CardPictureService]).
 */
@Component
class CardPictures(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
    private val clock: AuthClock,
    properties: CardPicturesProperties,
) {
    private val spool = CardPictureSpool(Path.of(properties.spool))
    private val random = SecureRandom()

    private val localStore: AssetStore? by lazy {
        if (assets.isLocal) LocalFolderAssetStore(AssetStores.localFolder(assets.storeRoot)) else null
    }

    /**
     * What a save may store: [document] without removed pictures, the IDs it keeps, in order, and
     * the removed IDs it [dropped], in document order (the save's answer, plan 3.1).
     */
    class SaveCheck(
        val errors: List<TacticError>,
        val document: TacticDocument,
        val kept: List<String>,
        val dropped: List<String>,
    )

    /**
     * The checks of spec 6.5-14 for a save of tactic [tacticId] by [ownerId] (plan 3.1, 9). Every ID
     * the document names is locked (`for update`, in ID order) until the save commits, so the
     * cleanup cannot remove a pending picture this save attaches. Errors are at
     * `[root]/parties/N/steps/M/picture/id`, so the path names the card:
     *
     * - not of the ID form, no such row, or a row of another tactic: `unknownPicture`;
     * - an ID a card before already has: `duplicatePicture`;
     * - past [TacticLimits.PICTURES_PER_TACTIC], or with the member's attached pictures of other
     *   tactics past [TacticLimits.PICTURES_PER_MEMBER] or [TacticLimits.PICTURE_BYTES_PER_MEMBER]:
     *   `pictureQuota`, only for a picture it does not hold yet (adding is refused, keeping is not).
     *
     * A removed picture is no error: the card loses it in [SaveCheck.document].
     */
    fun checkSave(
        tacticId: Long,
        ownerId: Long,
        document: TacticDocument,
        root: String,
    ): SaveCheck {
        val refs = refsOf(document)
        if (refs.isEmpty()) return SaveCheck(emptyList(), document, emptyList(), emptyList())
        val rows =
            dsl
                .select(CARD_PICTURES.ID, CARD_PICTURES.TACTIC_ID, CARD_PICTURES.STATE, CARD_PICTURES.BYTES)
                .from(CARD_PICTURES)
                .where(CARD_PICTURES.ID.`in`(wellFormed(refs.map { it.id })))
                .orderBy(CARD_PICTURES.ID)
                .forUpdate()
                .fetch()
                .associateBy { it.value1()!! }
        val (otherCount, otherBytes) = attachedOf(ownerId, exceptTactic = tacticId)

        val errors = mutableListOf<TacticError>()
        val dropped = HashSet<Pair<Int, Int>>()
        val droppedIds = LinkedHashSet<String>()
        val kept = LinkedHashSet<String>()
        // The pictures the tactic holds already stay, on any card (one saved under a larger limit still
        // saves); each new picture is counted on top of all of them, so no card order lets one through.
        val held =
            refs
                .map { it.id }
                .distinct()
                .mapNotNull { rows[it] }
                .filter { it.value2() == tacticId && it.value3() == ATTACHED }
        var inTactic = held.size
        var count = otherCount + held.size
        var bytes = otherBytes + held.sumOf { it.value4()!!.toLong() }
        for (ref in refs) {
            val path = "$root/parties/${ref.party}/steps/${ref.step}/picture/id"
            val row = rows[ref.id]
            when {
                row == null || row.value2() != tacticId -> {
                    errors += TacticError(TacticReason.UNKNOWN_PICTURE, path)
                }

                row.value3() == REMOVED -> {
                    dropped += ref.party to ref.step
                    droppedIds += ref.id
                }

                ref.id in kept -> {
                    errors += TacticError(TacticReason.DUPLICATE_PICTURE, path)
                }

                else -> {
                    kept += ref.id
                    if (row.value3() != ATTACHED) {
                        inTactic++
                        count++
                        bytes += row.value4()!!
                        if (inTactic > TacticLimits.PICTURES_PER_TACTIC ||
                            count > TacticLimits.PICTURES_PER_MEMBER ||
                            bytes > TacticLimits.PICTURE_BYTES_PER_MEMBER
                        ) {
                            errors += TacticError(TacticReason.PICTURE_QUOTA, path)
                        }
                    }
                }
            }
        }
        return SaveCheck(
            errors,
            withPictures(document) { party, step, _ -> (party to step) !in dropped },
            kept.toList(),
            droppedIds.toList(),
        )
    }

    /**
     * After a save of tactic [tacticId] that [checkSave] passed: its pending pictures in [kept]
     * become attached, and its attached pictures not in [kept] are removed (`deleted`), their
     * objects deleted after the commit (plan 3.4). The draft is not looked at: a save empties it.
     */
    fun attach(
        tacticId: Long,
        kept: List<String>,
    ) {
        val now = now()
        if (kept.isNotEmpty()) {
            dsl
                .update(CARD_PICTURES)
                .set(CARD_PICTURES.STATE, ATTACHED)
                .set(CARD_PICTURES.ATTACHED_AT, now)
                .where(CARD_PICTURES.ID.`in`(kept).and(CARD_PICTURES.STATE.eq(PENDING)))
                .execute()
        }
        remove(
            CARD_PICTURES.TACTIC_ID
                .eq(tacticId)
                .and(CARD_PICTURES.STATE.eq(ATTACHED))
                .and(if (kept.isEmpty()) DSL.trueCondition() else CARD_PICTURES.ID.notIn(kept)),
            now,
        )
    }

    /**
     * A tactic delete (plan 3.4): every picture of [tacticId] not removed yet, before the row goes.
     * The tactic row is locked first, then the pictures, in the order of a save ([checkSave] runs
     * after the save locked its tactic), so the two never wait for each other.
     */
    fun removeOfTactic(tacticId: Long) {
        lockTactics(TACTICS.ID.eq(tacticId))
        remove(CARD_PICTURES.TACTIC_ID.eq(tacticId), now())
    }

    /**
     * A withdrawal (spec 6.6): every picture [memberId] owns, before the member row goes. The
     * member's tactics are locked first (in ID order), as in [removeOfTactic].
     */
    fun removeOfOwner(memberId: Long) {
        lockTactics(TACTICS.AUTHOR_ID.eq(memberId))
        remove(CARD_PICTURES.OWNER_ID.eq(memberId), now())
    }

    private fun lockTactics(condition: org.jooq.Condition) {
        dsl
            .select(TACTICS.ID)
            .from(TACTICS)
            .where(condition)
            .orderBy(TACTICS.ID)
            .forUpdate()
            .fetch()
    }

    /**
     * The side map of the read and edit answers (spec 6.3): the pictures of tactic [tacticId] among
     * [ids], in their order, without removed ones and those of other tactics.
     */
    fun sideMap(
        tacticId: Long,
        ids: Collection<String>,
    ): Map<String, TacticPicture> {
        val wanted = wellFormed(ids)
        if (wanted.isEmpty()) return emptyMap()
        val found =
            dsl
                .selectFrom(CARD_PICTURES)
                .where(
                    CARD_PICTURES.ID
                        .`in`(wanted)
                        .and(CARD_PICTURES.TACTIC_ID.eq(tacticId))
                        .and(CARD_PICTURES.STATE.ne(REMOVED)),
                ).fetch()
                .associateBy { it.id!! }
        return wanted.mapNotNull { id -> found[id]?.let { id to it } }.toMap(LinkedHashMap()).mapValues { (_, row) ->
            TacticPicture(
                url = assets.urlOf(row.storageKey)!!,
                thumbUrl = assets.urlOf(row.thumbKey)!!,
                width = row.width!!,
                height = row.height!!,
                stored = row.storedAt != null,
            )
        }
    }

    /**
     * A fork's pictures (plan 7; spec 6.3): each picture of the source tactic [sourceTacticId] that
     * [document] names and that is not removed gets a new row of [ownerId] in tactic [forkId], with
     * new keys and `source_picture_id` at the first upload of its family, and a copy job after the
     * commit. Pictures past the member's attached quota are left out and counted. Answers the
     * document with the new IDs, or null when it names no picture (the stored value is kept then),
     * and the count left out. The source rows are read `for share`: a removal waits for the copy.
     */
    fun copyForFork(
        sourceTacticId: Long,
        forkId: Long,
        ownerId: Long,
        document: TacticDocument,
    ): Pair<TacticDocument?, Int> {
        val refs = refsOf(document)
        if (refs.isEmpty()) return null to 0
        val sources =
            dsl
                .selectFrom(CARD_PICTURES)
                .where(
                    CARD_PICTURES.ID
                        .`in`(wellFormed(refs.map { it.id }))
                        .and(CARD_PICTURES.TACTIC_ID.eq(sourceTacticId))
                        .and(CARD_PICTURES.STATE.ne(REMOVED)),
                ).orderBy(CARD_PICTURES.ID)
                .forShare()
                .fetch()
                .associateBy { it.id!! }
        var (count, bytes) = attachedOf(ownerId, exceptTactic = null)
        val now = now()
        val copies = HashMap<String, String>()
        var dropped = 0
        for (ref in refs) {
            if (ref.id in copies) continue
            val source = sources[ref.id] ?: continue
            if (count + 1 > TacticLimits.PICTURES_PER_MEMBER ||
                bytes + source.bytes!! > TacticLimits.PICTURE_BYTES_PER_MEMBER
            ) {
                dropped++
                continue
            }
            count++
            bytes += source.bytes!!
            val id = CardPictureService.PICTURE_ID_PREFIX + hex(PICTURE_ID_BYTES)
            val name = hex(KEY_BYTES) + "." + source.storageKey!!.substringAfterLast('.')
            val storageKey = CardPictureService.PREFIX + name
            val thumbKey = CardPictureService.THUMB_PREFIX + name
            val stored =
                localStore?.let { copyLocally(it, source.storageKey!!, source.thumbKey!!, storageKey, thumbKey) }
                    ?: false
            dsl
                .insertInto(CARD_PICTURES)
                .set(CARD_PICTURES.ID, id)
                .set(CARD_PICTURES.TACTIC_ID, forkId)
                .set(CARD_PICTURES.OWNER_ID, ownerId)
                .set(CARD_PICTURES.STORAGE_KEY, storageKey)
                .set(CARD_PICTURES.THUMB_KEY, thumbKey)
                .set(CARD_PICTURES.CONTENT_SHA256, source.contentSha256)
                .set(CARD_PICTURES.SOURCE_PICTURE_ID, source.sourcePictureId ?: source.id)
                .set(CARD_PICTURES.WIDTH, source.width)
                .set(CARD_PICTURES.HEIGHT, source.height)
                .set(CARD_PICTURES.BYTES, source.bytes)
                .set(CARD_PICTURES.STATE, ATTACHED)
                .set(CARD_PICTURES.STORED_AT, if (stored) now else null)
                .set(CARD_PICTURES.CREATED_AT, now)
                .set(CARD_PICTURES.ATTACHED_AT, now)
                .execute()
            copies[ref.id] = id
        }
        val copied = copies.values.toList()
        afterCommit("copy") { copied.forEach { spool.writeJob(it, SpoolAction.COPY) } }
        val rewritten =
            mapPictures(document) { _, _, picture -> copies[picture.id]?.let(::CardPictureRef) }
        return rewritten to dropped
    }

    /**
     * Before an upload to tactic [tacticId] by [memberId] (spec 6.5 limits), each over it a
     * `pictureQuota`: at most [TacticLimits.PENDING_PICTURES_PER_TACTIC] pending pictures the
     * tactic's document or stored draft names (an upload the draft does not name yet is not
     * counted), and at most [TacticLimits.PICTURES_PER_MEMBER] pending pictures and
     * [TacticLimits.PICTURE_BYTES_PER_MEMBER] pending bytes of the member over all tactics, named or
     * not. The bytes are those already stored, so the new picture can take the total past the
     * limit by itself. Attached pictures are the save's to count. Nothing is deleted here: the daily
     * cleanup removes the unnamed ones. Then at most [TacticLimits.PICTURE_UPLOADS_PER_HOUR] uploads
     * of the member in the last hour, whatever became of them (`pictureHourly`). A fork's copies are
     * no uploads. The member's totals come first: the named count reads the tactic's document and
     * draft for each of its pending rows, so it runs only when they pass.
     */
    fun checkUpload(
        tacticId: Long,
        memberId: Long,
    ) {
        val pending = CARD_PICTURES.STATE.eq(PENDING)
        val (count, bytes) =
            dsl
                .select(DSL.count(), DSL.coalesce(DSL.sum(CARD_PICTURES.BYTES), DSL.inline(java.math.BigDecimal.ZERO)))
                .from(CARD_PICTURES)
                .where(pending.and(CARD_PICTURES.OWNER_ID.eq(memberId)))
                .fetchSingle()
        if (count >= TacticLimits.PICTURES_PER_MEMBER || bytes.toLong() >= TacticLimits.PICTURE_BYTES_PER_MEMBER) {
            throw TacticException(TacticProblemCode.PICTURE_QUOTA)
        }
        val named =
            dsl.fetchCount(CARD_PICTURES, pending.and(CARD_PICTURES.TACTIC_ID.eq(tacticId)).and(namedByItsTactic()))
        if (named >= TacticLimits.PENDING_PICTURES_PER_TACTIC) throw TacticException(TacticProblemCode.PICTURE_QUOTA)
        val since = now().minus(HOUR)
        val uploads =
            dsl.fetchCount(
                CARD_PICTURES,
                CARD_PICTURES.OWNER_ID
                    .eq(memberId)
                    .and(CARD_PICTURES.SOURCE_PICTURE_ID.isNull)
                    .and(CARD_PICTURES.CREATED_AT.gt(since)),
            )
        if (uploads >= TacticLimits.PICTURE_UPLOADS_PER_HOUR) throw TacticException(TacticProblemCode.PICTURE_HOURLY)
    }

    /**
     * Holds the member's upload lock until the transaction ends, so [checkUpload] and the new row
     * of one upload come before or after another's. An advisory lock: no table row is locked, so
     * it adds no lock order to the saves, deletes and withdrawals.
     */
    fun lockUploads(memberId: Long) {
        dsl.execute(
            "select pg_advisory_xact_lock(hashtext(" +
                "'mollu.card_picture_uploads:' || current_schema() || ':' || cast(? as text)))",
            memberId,
        )
    }

    /**
     * One admin removal the author is told about (spec 11.4 "The author is told"; design standard 60):
     * the pictures of one removal that the saved document still points at.
     */
    data class PictureRemoval(
        val count: Int,
        val reason: String,
        val removedAt: java.time.Instant,
        val pictureIds: List<String>,
    )

    /**
     * The admin removals of the last [NOTICE_DAYS] days among the pictures tactic [tacticId]'s saved
     * document points at, newest first. For the author and the admins only.
     */
    fun removalsOf(tacticId: Long): List<PictureRemoval> =
        noticed(listOf(tacticId))
            .groupBy { it.removedAt to it.note }
            .map { (key, rows) -> PictureRemoval(rows.size, key.second, key.first, rows.map { it.id }) }
            .sortedByDescending { it.removedAt }

    /** For 내 택틱: how many such pictures each of [tacticIds] points at, when any. */
    fun removedCounts(tacticIds: Collection<Long>): Map<Long, Int> =
        noticed(tacticIds).groupingBy { it.tacticId }.eachCount()

    private class Noticed(
        val id: String,
        val tacticId: Long,
        val note: String,
        val removedAt: java.time.Instant,
    )

    private fun noticed(tacticIds: Collection<Long>): List<Noticed> {
        if (tacticIds.isEmpty()) return emptyList()
        return dsl
            .select(CARD_PICTURES.ID, CARD_PICTURES.TACTIC_ID, CARD_PICTURES.REMOVED_NOTE, CARD_PICTURES.REMOVED_AT)
            .from(CARD_PICTURES)
            .join(TACTICS)
            .on(TACTICS.ID.eq(CARD_PICTURES.TACTIC_ID))
            .where(
                CARD_PICTURES.TACTIC_ID
                    .`in`(tacticIds)
                    .and(CARD_PICTURES.STATE.eq(REMOVED))
                    .and(CARD_PICTURES.REMOVED_REASON.eq(ADMIN))
                    .and(CARD_PICTURES.REMOVED_AT.gt(now().minusDays(NOTICE_DAYS)))
                    // The saved document still points at it, as the cleanup's orphan check reads it.
                    .and(DSL.position(TACTICS.DOCUMENT.cast(SQLDataType.VARCHAR), CARD_PICTURES.ID).gt(0)),
            ).orderBy(CARD_PICTURES.REMOVED_AT.desc(), CARD_PICTURES.ID)
            .fetch {
                Noticed(
                    it.value1()!!,
                    it.value2()!!,
                    it.value3() ?: DEFAULT_REMOVED_NOTE,
                    it.value4()!!.toInstant(),
                )
            }
    }

    /** A live picture for the admin's report list. */
    data class LivePicture(
        val pictureId: String,
        val thumbUrl: String,
        val url: String,
    )

    /** What 그림 지우기 finds by an address (spec 8 `find-by-address`, design standard 54). */
    class Found(
        val pictureId: String,
        val url: String,
        val thumbUrl: String,
        val tacticPublicId: String?,
        val familySize: Int,
    )

    /**
     * The live picture whose large or thumbnail key [url] names, whatever its tactic's visibility
     * (plan 8 "Admin, by address"), or null when no live row has it. [url] is the address as the
     * answers give it ([AssetsProperties.urlOf]); with a site-relative base, as in development, an
     * absolute address whose path starts with the base is read by its path too. Throws
     * [IllegalArgumentException] for an address that is no card picture's.
     */
    fun findByAddress(url: String): Found? {
        val key = keyOf(url) ?: throw IllegalArgumentException("not a card picture address")
        val row =
            dsl
                .selectFrom(CARD_PICTURES)
                .where(
                    CARD_PICTURES.STORAGE_KEY
                        .eq(key)
                        .or(CARD_PICTURES.THUMB_KEY.eq(key))
                        .and(CARD_PICTURES.STATE.ne(REMOVED)),
                ).fetchOne() ?: return null
        val tactic =
            if (row.state == ATTACHED) {
                row.tacticId?.let { dsl.fetchValue(TACTICS.PUBLIC_ID, TACTICS.ID.eq(it)) }
            } else {
                null
            }
        return Found(
            pictureId = row.id!!,
            url = assets.urlOf(row.storageKey)!!,
            thumbUrl = assets.urlOf(row.thumbKey)!!,
            tacticPublicId = tactic,
            familySize = dsl.fetchCount(CARD_PICTURES, family(row.sourcePictureId ?: row.id!!, row.contentSha256!!)),
        )
    }

    /** The live card pictures of each of [tacticIds], oldest first: the admin's report list (spec 11.4). */
    fun liveOf(tacticIds: Collection<Long>): Map<Long, List<LivePicture>> =
        if (tacticIds.isEmpty()) {
            emptyMap()
        } else {
            dsl
                .selectFrom(CARD_PICTURES)
                .where(CARD_PICTURES.TACTIC_ID.`in`(tacticIds).and(CARD_PICTURES.STATE.ne(REMOVED)))
                .orderBy(CARD_PICTURES.CREATED_AT, CARD_PICTURES.ID)
                .fetch()
                .groupBy({ it.tacticId!! }) {
                    LivePicture(it.id!!, assets.urlOf(it.thumbKey)!!, assets.urlOf(it.storageKey)!!)
                }
        }

    /** Whether [pictureId] is a live picture of tactic [tacticId]. */
    fun isLiveIn(
        pictureId: String,
        tacticId: Long,
    ): Boolean =
        dsl.fetchExists(
            CARD_PICTURES,
            CARD_PICTURES.ID
                .eq(pictureId)
                .and(CARD_PICTURES.TACTIC_ID.eq(tacticId))
                .and(CARD_PICTURES.STATE.ne(REMOVED)),
        )

    /**
     * 그림 지우기's removal (spec 8 `remove`, plan 8): picture [pictureId] and every live row of its
     * family, by family root or by the same hash, become removed (`admin`); their objects are
     * deleted and their paths invalidated after the commit, by the worker. One
     * `moderation_actions` row by [adminId] names the picture's tactic (spec 6.2). Answers the rows
     * removed, or null when [pictureId] is no live picture. The family's tactics are locked first,
     * in ID order, as a tactic delete does ([removeOfTactic]). The admin's [reason], when given, is
     * logged with the count (legal D2).
     */
    fun removeFamily(
        pictureId: String,
        adminId: Long,
        reason: String? = null,
    ): Int? {
        if (!CardPictureSpool.PICTURE_ID.matches(pictureId)) return null
        val live = CARD_PICTURES.ID.eq(pictureId).and(CARD_PICTURES.STATE.ne(REMOVED))
        val first = dsl.selectFrom(CARD_PICTURES).where(live).fetchOne() ?: return null
        val family = family(first.sourcePictureId ?: first.id!!, first.contentSha256!!)
        val tactics =
            dsl
                .selectDistinct(CARD_PICTURES.TACTIC_ID)
                .from(CARD_PICTURES)
                .where(family.and(CARD_PICTURES.TACTIC_ID.isNotNull))
                .fetch(CARD_PICTURES.TACTIC_ID)
        if (tactics.isNotEmpty()) lockTactics(TACTICS.ID.`in`(tactics))
        // Read again under the lock: a save or another removal may have changed it meanwhile.
        val row =
            dsl
                .selectFrom(CARD_PICTURES)
                .where(live)
                .forUpdate()
                .fetchOne() ?: return null
        val now = now()
        // A fork that commits meanwhile adds a copy the statement did not see; each new statement
        // sees it, so remove again until none is left. A takedown must not leave one behind.
        // Bounded: copies still appearing after that many rounds fail the removal (rolled back).
        var removed = 0
        for (round in 1..FAMILY_ROUNDS + 1) {
            val more = remove(family, now, ADMIN, reason ?: DEFAULT_REMOVED_NOTE)
            if (more == 0) break
            check(round <= FAMILY_ROUNDS) { "picture $pictureId: copies still appear after $FAMILY_ROUNDS rounds" }
            removed += more
        }
        val tactic =
            if (row.state == ATTACHED) {
                row.tacticId?.let {
                    dsl
                        .select(TACTICS.ID, TACTICS.PUBLIC_ID, TACTICS.TITLE)
                        .from(TACTICS)
                        .where(TACTICS.ID.eq(it))
                        .fetchOne()
                }
            } else {
                null
            }
        dsl
            .insertInto(MODERATION_ACTIONS)
            .set(MODERATION_ACTIONS.ADMIN_ID, adminId)
            .set(MODERATION_ACTIONS.TARGET_KIND, tactic?.let { TACTIC_TARGET })
            .set(MODERATION_ACTIONS.TARGET_ID, tactic?.value1())
            .set(MODERATION_ACTIONS.TARGET_TEXT, tactic?.let { "${it.value2()} ${it.value3()}" } ?: NOT_ATTACHED_TEXT)
            .set(MODERATION_ACTIONS.ACTION, REMOVE_CARD_PICTURE)
            .set(MODERATION_ACTIONS.REASON, listOfNotNull(reason, "family $removed").joinToString(" · "))
            .set(MODERATION_ACTIONS.CREATED_AT, now)
            .execute()
        return removed
    }

    /** The live rows of the family of [root] (a copy's `source_picture_id`, or the upload's own ID) or of hash [sha256]. */
    private fun family(
        root: String,
        sha256: String,
    ): org.jooq.Condition =
        DSL
            .coalesce(CARD_PICTURES.SOURCE_PICTURE_ID, CARD_PICTURES.ID)
            .eq(root)
            .or(CARD_PICTURES.CONTENT_SHA256.eq(sha256))
            .and(CARD_PICTURES.STATE.ne(REMOVED))

    /** The key [url] names, if it is a card picture's address under the asset base. */
    private fun keyOf(url: String): String? {
        val base = assets.baseUrl
        val rest =
            when {
                url.startsWith(base) -> {
                    url.removePrefix(base)
                }

                base.startsWith("/") -> {
                    runCatching { URI(url) }
                        .getOrNull()
                        ?.takeIf { it.scheme == "https" || it.scheme == "http" }
                        ?.rawPath
                        ?.takeIf { it.startsWith(base) }
                        ?.removePrefix(base)
                }

                else -> {
                    null
                }
            }
        return rest?.takeIf { PICTURE_KEY.matches(it) }
    }

    /** Marks the rows of [condition] not removed yet removed ([reason]); deletes after commit; answers how many. */
    private fun remove(
        condition: org.jooq.Condition,
        now: OffsetDateTime,
        reason: String = DELETED,
        note: String? = null,
    ): Int {
        val removed =
            dsl
                .update(CARD_PICTURES)
                .set(CARD_PICTURES.STATE, REMOVED)
                .set(CARD_PICTURES.REMOVED_REASON, reason)
                .set(CARD_PICTURES.REMOVED_AT, now)
                .set(CARD_PICTURES.REMOVED_NOTE, note)
                .where(condition.and(CARD_PICTURES.STATE.ne(REMOVED)))
                .returningResult(CARD_PICTURES.ID, CARD_PICTURES.STORAGE_KEY, CARD_PICTURES.THUMB_KEY)
                .fetch()
                .map { Triple(it.value1()!!, it.value2()!!, it.value3()!!) }
        if (removed.isEmpty()) return 0
        afterCommit("delete") {
            for ((id, storageKey, thumbKey) in removed) {
                spool.writeJob(id, SpoolAction.DELETE)
                localStore?.let {
                    it.delete(storageKey)
                    it.delete(thumbKey)
                }
            }
        }
        return removed.size
    }

    /** The attached pictures of [ownerId], outside tactic [exceptTactic]: their count and bytes. */
    private fun attachedOf(
        ownerId: Long,
        exceptTactic: Long?,
    ): Pair<Long, Long> {
        val total = DSL.coalesce(DSL.sum(CARD_PICTURES.BYTES), DSL.inline(java.math.BigDecimal.ZERO))
        val row =
            dsl
                .select(DSL.count(), total)
                .from(CARD_PICTURES)
                .where(
                    CARD_PICTURES.OWNER_ID
                        .eq(ownerId)
                        .and(CARD_PICTURES.STATE.eq(ATTACHED))
                        .and(
                            if (exceptTactic ==
                                null
                            ) {
                                DSL.trueCondition()
                            } else {
                                CARD_PICTURES.TACTIC_ID.ne(exceptTactic)
                            },
                        ),
                ).fetchSingle()
        return row.value1()!!.toLong() to row.value2()!!.toLong()
    }

    private fun copyLocally(
        store: AssetStore,
        fromLarge: String,
        fromThumb: String,
        toLarge: String,
        toThumb: String,
    ): Boolean {
        val large = store.read(fromLarge) ?: return false
        val thumb = store.read(fromThumb) ?: return false
        val extension = toLarge.substringAfterLast('.')
        val type = StoredFormat.entries.first { it.extension == extension }.contentType
        store.put(toLarge, large, type)
        store.put(toThumb, thumb, type)
        return true
    }

    /**
     * Runs [action] after the transaction commits, or at once without one. A failure is logged, not
     * thrown: the save has committed, and the next daily cleanup writes the jobs again. Only the
     * exception's class is logged: file system messages name the spool path, which holds the
     * picture ID.
     */
    private fun afterCommit(
        what: String,
        action: () -> Unit,
    ) {
        val guarded = {
            try {
                action()
            } catch (e: Exception) {
                log.warn(
                    "Card picture {} jobs not written ({}); the next daily cleanup writes them again",
                    what,
                    e.javaClass.simpleName,
                )
            }
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            guarded()
            return
        }
        TransactionSynchronizationManager.registerSynchronization(
            object : TransactionSynchronization {
                override fun afterCommit() = guarded()
            },
        )
    }

    private fun now(): OffsetDateTime = clock.now().atOffset(ZoneOffset.UTC)

    private fun hex(bytes: Int): String = HexFormat.of().formatHex(ByteArray(bytes).also(random::nextBytes))

    /** A card's picture ID, with the card's party and step index. */
    private class Ref(
        val party: Int,
        val step: Int,
        val id: String,
    )

    companion object {
        private val log = LoggerFactory.getLogger(CardPictures::class.java)

        const val PENDING = "pending"
        const val ATTACHED = "attached"
        const val REMOVED = "removed"
        const val DELETED = "deleted"
        const val ADMIN = "admin"

        /** The reason recorded when the admin gives none (spec 11.4). */
        const val DEFAULT_REMOVED_NOTE = "운영자가 지웠습니다"

        /** How long the author is told: the removed row's tactic link lasts as long (KEEP_REMOVED). */
        const val NOTICE_DAYS = 30L

        /** The log's action, target kind and the target text of a picture not attached yet (spec 6.2). */
        const val REMOVE_CARD_PICTURE = "removeCardPicture"
        const val TACTIC_TARGET = "tactic"
        const val NOT_ATTACHED_TEXT = "(첨부 전 그림)"

        /** How many times a removal takes the family again for copies forked meanwhile. */
        const val FAMILY_ROUNDS = 3

        /** A large or thumbnail key as the upload makes it ([CardPictureService]). */
        private val PICTURE_KEY =
            Regex("^" + Regex.escape(CardPictureService.PREFIX) + "(thumb/)?[0-9a-f]{32}\\.(webp|jpg)$")

        private const val PICTURE_ID_BYTES = 8
        private const val KEY_BYTES = 16
        private val HOUR: Duration = Duration.ofHours(1)

        /**
         * Whether the picture's own tactic names its ID in the document or the stored draft, as text
         * (the cleanup's rule: a picture named so is never an orphan).
         */
        fun namedByItsTactic(): Condition {
            val draftText = DSL.coalesce(TACTICS.DRAFT.cast(SQLDataType.VARCHAR), DSL.inline(""))
            return DSL.exists(
                DSL
                    .selectOne()
                    .from(TACTICS)
                    .where(
                        TACTICS.ID.eq(CARD_PICTURES.TACTIC_ID).and(
                            DSL
                                .position(TACTICS.DOCUMENT.cast(SQLDataType.VARCHAR), CARD_PICTURES.ID)
                                .gt(0)
                                .or(DSL.position(draftText, CARD_PICTURES.ID).gt(0)),
                        ),
                    ),
            )
        }

        /** The picture IDs the document's cards name, in card order, each as often as it is named. */
        fun idsOf(document: TacticDocument): List<String> = refsOf(document).map { it.id }

        /**
         * The picture IDs a draft names: the text `id` of any object under a key `picture`, wherever
         * it is. The draft is the screen's to shape (spec 6.5), so no path is assumed.
         */
        fun idsInDraft(draft: JsonNode?): Set<String> {
            val ids = LinkedHashSet<String>()

            fun walk(node: JsonNode) {
                if (node.isObject) {
                    val id = node["picture"]?.takeIf { it.isObject }?.get("id")
                    if (id != null && id.isString) ids += id.asString()
                }
                if (node.isContainer) node.values().forEach(::walk)
            }
            draft?.let(::walk)
            return ids
        }

        private fun refsOf(document: TacticDocument): List<Ref> =
            document.parties.flatMapIndexed { p, party ->
                party.steps.mapIndexedNotNull { s, step -> (step as? Step.Card)?.picture?.let { Ref(p, s, it.id) } }
            }

        private fun wellFormed(ids: Collection<String>): List<String> =
            ids.filter { CardPictureSpool.PICTURE_ID.matches(it) }.distinct()

        /** [document] with each card's picture kept where [keep] says so. */
        private fun withPictures(
            document: TacticDocument,
            keep: (Int, Int, CardPictureRef) -> Boolean,
        ): TacticDocument = mapPictures(document) { p, s, picture -> picture.takeIf { keep(p, s, picture) } }

        /** [document] with each card's picture replaced by [map] (null: none). */
        private fun mapPictures(
            document: TacticDocument,
            map: (Int, Int, CardPictureRef) -> CardPictureRef?,
        ): TacticDocument =
            document.copy(
                parties =
                    document.parties.mapIndexed { p, party ->
                        party.copy(
                            steps =
                                party.steps.mapIndexed { s, step ->
                                    if (step is Step.Card && step.picture != null) {
                                        step.copy(picture = map(p, s, step.picture))
                                    } else {
                                        step
                                    }
                                },
                        )
                    },
            )
    }
}
