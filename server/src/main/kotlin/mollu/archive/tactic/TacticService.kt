package mollu.archive.tactic

import mollu.archive.account.Role
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Region
import mollu.archive.basedata.StudentExTag
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_LOBBY_BACKGROUNDS
import mollu.archive.jooq.tables.references.SEASONS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_PARTIES
import mollu.archive.jooq.tables.references.USERS
import mollu.archive.picture.CardPictures
import mollu.archive.security.AuthClock
import mollu.archive.security.Viewer
import mollu.archive.tactic.document.Block
import mollu.archive.tactic.document.CURRENT_SCHEMA_VERSION
import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import org.jooq.DSLContext
import org.jooq.JSON
import org.jooq.Record
import org.jooq.impl.DSL
import org.springframework.orm.ObjectOptimisticLockingFailureException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import java.security.SecureRandom
import java.time.ZoneOffset
import java.util.Base64

/** A refusal of the tactic API, answered as a [TacticProblem] by the controller. */
class TacticException(
    val code: TacticProblemCode,
    val errors: List<TacticError>? = null,
    val currentRevision: Long? = null,
) : RuntimeException(code.code)

/**
 * The tactic API's work (plan step 6, section 6), one transaction per call. The save, the draft
 * save and the edit read go through the JPA entity, so that the revision is its `@Version`; the
 * read of one tactic, the fork, the visibility change and the delete are jOOQ, so that the read
 * rule is one SQL condition, a fork copies the stored document as it is, and a stored document
 * that no longer reads back can still be deleted.
 *
 * The save and the visibility change both lock the tactic row first, so one waits for the other
 * (plan step 11, section 3.2): the publish condition is always checked against the visibility and
 * the content that are really there.
 *
 * "Now" is always [AuthClock.now], cut to the microsecond PostgreSQL keeps: a time an answer gives
 * is the time a later read gives.
 *
 * Every save sets `updated_at` and every draft save `draft_saved_at` to now, so the row is always
 * changed and Hibernate always writes it, raising the revision by one. Only two writes of one
 * tactic in the same microsecond with the same content could leave it as it was.
 */
@Service
class TacticService(
    private val tactics: TacticRepository,
    private val dsl: DSLContext,
    private val validator: TacticValidator,
    private val summaries: PartySummaryWriter,
    private val clock: AuthClock,
    private val assets: AssetsProperties,
    private val pictures: CardPictures,
) {
    private val random = SecureRandom()

    /** `POST /tactics`: a private tactic with an empty document and revision 0. */
    @Transactional
    fun create(
        memberId: Long,
        request: CreateTacticRequest,
    ): CreateTacticResponse {
        val errors = validator.validateCreate(request)
        if (errors.isNotEmpty()) throw TacticException(TacticProblemCode.TACTIC_REJECTED, errors)
        val now = clock.now()
        val tactic =
            Tactic(
                publicId = newPublicId(),
                authorId = memberId,
                title = filledTitle(request.title, request.bossKey)!!,
                description = "",
                bossKey = request.bossKey,
                content = request.content,
                terrain = request.terrain,
                armorType = request.armorType,
                difficulty = request.difficulty,
                visibility = Visibility.PRIVATE,
                isFork = false,
                document = TacticDocument(CURRENT_SCHEMA_VERSION, emptyList()),
                documentSchemaVersion = CURRENT_SCHEMA_VERSION,
                revision = 0,
                createdAt = now,
                updatedAt = now,
            )
        // No parties yet, so no summary. A clash of two random 128-bit IDs is not retried: the
        // transaction is broken after the unique violation anyway (plan step 6, section 5).
        val saved = tactics.saveAndFlush(tactic)
        return CreateTacticResponse(saved.publicId, saved.revision)
    }

    /**
     * The title a create stores (spec 8): [title] as written (not trimmed), or, when it is missing,
     * empty or only whitespace, the temporary name of the boss. The author changes it later. Null
     * only when the boss does not exist ([TacticValidator.validateCreate] looked already).
     */
    private fun filledTitle(
        title: String?,
        bossKey: String,
    ): String? = if (title != null && title.isNotBlank()) title else temporaryTitle(bossKey)

    /**
     * The title a save stores (spec 8). An empty or whitespace-only title is filled as on create,
     * with the boss of this save. When the save changes the boss and the title is exactly the old
     * boss's temporary name (compared as sent, not trimmed), it becomes the new boss's: the name was
     * the server's, not the author's. Any other title is kept as sent, never trimmed. Null only
     * when the title is empty and the new boss does not exist, which the validator then refuses.
     */
    private fun savedTitle(
        title: String,
        oldBossKey: String,
        newBossKey: String,
    ): String? {
        if (title.isBlank()) return temporaryTitle(newBossKey)
        if (oldBossKey != newBossKey && title == temporaryTitle(oldBossKey)) {
            return temporaryTitle(newBossKey) ?: title
        }
        return title
    }

    /** "{boss name} 택틱", such as "비나 택틱" (spec 8), or null when there is no such boss. */
    private fun temporaryTitle(bossKey: String): String? {
        // A key the validator refuses (U+0000) must not reach the query: PostgreSQL would fail with a 500.
        if (!TacticText.isAllowed(bossKey, multiline = false)) return null
        val bossName =
            dsl
                .select(BOSSES.NAME)
                .from(BOSSES)
                .where(BOSSES.KEY.eq(bossKey))
                .fetchOne()
                ?.value1() ?: return null
        return "$bossName 택틱"
    }

    /**
     * `GET /tactics/{publicId}`: one jOOQ query under [TacticRules.readableBy]. A tactic the viewer
     * may not read is not found, the same as one that does not exist. The stored document is read
     * with the strict mapper: one that no longer reads back fails loudly instead of losing parts.
     * The boss (with the card's pictures, spec 8, 2026-12-06) and the season come with the row; the
     * takedown flags of the picture prefixes are one query, as on the cards; the students, the
     * gimmicks and the EX step tags the document points at are one query each.
     *
     * Five statements (the row, the picture takedowns, its gimmicks, its EX step tags, its
     * students) under one snapshot, so a base data import that commits in between cannot mix two
     * versions in one answer, as in BaseDataController. Read-only REPEATABLE READ never fails to
     * serialize.
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun read(
        publicId: String,
        viewer: Viewer?,
    ): TacticResponse {
        if (!isPublicId(publicId)) throw notFound()
        // The likes are counted, and the viewer's own like looked up, in the same statement (plan
        // step 11, section 6.3). A visitor has none, without a query.
        val likeCount = TacticCards.likeCount
        val liked = TacticCards.likedBy(viewer?.memberId)
        val row =
            dsl
                .select(
                    listOf(
                        *TACTICS.fields(),
                        USERS.DISPLAY_NAME,
                        USERS.ROLE,
                        BOSSES.NAME,
                        BOSSES.ARMOR_TYPE,
                        BOSSES.SUB_ARMOR_TYPE,
                        *TacticCards.pictureColumns.toTypedArray(),
                        SEASONS.ID,
                        SEASONS.REGION,
                        SEASONS.SEASON_DISPLAY,
                        GLOBAL_PARTNER.SEASON_DISPLAY,
                        ORIGINAL.PUBLIC_ID,
                        ORIGINAL.TITLE,
                        ORIGINAL.AUTHOR_ID,
                        ORIGINAL.VISIBILITY,
                        ORIGINAL.HIDDEN_AT,
                        likeCount,
                        liked,
                    ),
                ).from(TACTICS)
                .join(USERS)
                .on(USERS.ID.eq(TACTICS.AUTHOR_ID))
                // tactics.boss_key references bosses: there is always one.
                .join(BOSSES)
                .on(BOSSES.KEY.eq(TACTICS.BOSS_KEY))
                // The boss's lobby background of the tactic's terrain, as on the cards; often none.
                .leftJoin(BOSS_LOBBY_BACKGROUNDS)
                .on(TacticCards.lobbyBackground)
                // Most tactics have no season tag.
                .leftJoin(SEASONS)
                .on(SEASONS.ID.eq(TACTICS.SEASON_ID))
                // The tag points at the row that represents the merged season; a Japanese one may
                // have a global partner.
                .leftJoin(GLOBAL_PARTNER)
                .on(GLOBAL_PARTNER.JP_SEASON_ID.eq(SEASONS.ID))
                // A fork's original, while it exists (its delete empties forked_from_id).
                .leftJoin(ORIGINAL)
                .on(ORIGINAL.ID.eq(TACTICS.FORKED_FROM_ID))
                .where(TACTICS.PUBLIC_ID.eq(publicId).and(TacticRules.readableBy(viewer)))
                .fetchOne() ?: throw notFound()
        // One that no longer reads back is a 500 whose exception holds no content (StoredTacticJson).
        val document = StoredTacticJson.readDocument(row.get(TACTICS.DOCUMENT)!!.data(), publicId)
        val content =
            TacticContent(
                title = row.get(TACTICS.TITLE)!!,
                description = row.get(TACTICS.DESCRIPTION)!!,
                bossKey = row.get(TACTICS.BOSS_KEY)!!,
                content = tacticCode(row.get(TACTICS.CONTENT), { Content.fromCode(it) }),
                terrain = tacticCode(row.get(TACTICS.TERRAIN), { Terrain.fromCode(it) }),
                armorType = tacticCode(row.get(TACTICS.ARMOR_TYPE), { ArmorType.fromCode(it) }),
                difficulty = tacticCode(row.get(TACTICS.DIFFICULTY), { Difficulty.fromCode(it) }),
                seasonId = row.get(TACTICS.SEASON_ID),
                videoUrl = row.get(TACTICS.VIDEO_URL),
                score = row.get(TACTICS.SCORE),
                document = document,
            )
        // The card's pictures, by the card's rules (spec 8, 2026-12-06, direction.md 5.10c).
        val bossPictures = TacticCards.bossOf(row, content.difficulty, TacticCards.takenDown(dsl, listOf(row)), assets)
        return TacticResponse(
            publicId = publicId,
            author =
                TacticAuthor(
                    row.get(USERS.DISPLAY_NAME)!!,
                    id = row.get(TACTICS.AUTHOR_ID).takeIf { viewer?.isAdmin == true },
                    admin = (row.get(USERS.ROLE) == Role.ADMIN.code).takeIf { viewer?.isAdmin == true },
                ),
            mine = viewer?.memberId == row.get(TACTICS.AUTHOR_ID),
            visibility = tacticCode(row.get(TACTICS.VISIBILITY), { Visibility.fromCode(it) }),
            hidden = row.get(TACTICS.HIDDEN_AT) != null,
            hiddenReason = row.get(TACTICS.HIDDEN_AT)?.let { row.get(TACTICS.HIDDEN_REASON) },
            pictureRemovals =
                if (viewer != null && (viewer.isAdmin || viewer.memberId == row.get(TACTICS.AUTHOR_ID))) {
                    pictures.removalsOf(row.get(TACTICS.ID)!!)
                } else {
                    null
                },
            isFork = row.get(TACTICS.IS_FORK)!!,
            forkedFrom = forkedFromOf(row, viewer),
            likeCount = row.get(likeCount)!!,
            liked = row.get(liked)!!,
            tactic = content,
            gimmicks = gimmicksOf(document),
            exTags = exTagsOf(document),
            boss =
                TacticBoss(
                    key = content.bossKey,
                    name = row.get(BOSSES.NAME)!!,
                    armorType = tacticCode(row.get(BOSSES.ARMOR_TYPE), { ArmorType.fromCode(it) }),
                    subArmorType =
                        row
                            .get(
                                BOSSES.SUB_ARMOR_TYPE,
                            )?.let { tacticCode(it, { c -> ArmorType.fromCode(c) }) },
                    portraitUrl = bossPictures.portraitUrl,
                    lobbyBgUrl = bossPictures.lobbyBgUrl,
                    portraitFace = bossPictures.portraitFace,
                    attackType = bossPictures.attackType,
                ),
            season =
                row.get(SEASONS.ID)?.let { id ->
                    val display = row.get(SEASONS.SEASON_DISPLAY)!!
                    when (tacticCode(row.get(SEASONS.REGION), { Region.fromCode(it) })) {
                        Region.JP -> TacticSeason(id, display, row.get(GLOBAL_PARTNER.SEASON_DISPLAY))
                        Region.GLOBAL -> TacticSeason(id, null, display)
                    }
                },
            students = studentsOf(document),
            pictures = pictures.sideMap(row.get(TACTICS.ID)!!, CardPictures.idsOf(document)),
            createdAt = row.get(TACTICS.CREATED_AT)!!.toInstant(),
            updatedAt = row.get(TACTICS.UPDATED_AT)!!.toInstant(),
            publishedAt = row.get(TACTICS.PUBLISHED_AT)?.toInstant(),
        )
    }

    /**
     * `POST /tactics/{publicId}/fork` (spec 4.1, plan step 11, section 6.1): a private copy for
     * [viewer], with the original as `forked_from_id` and revision 0, as if just made. The source
     * must be one the viewer may read (else 404, as if it did not exist) and not hidden (403 for
     * the author and the admins, who still read it).
     *
     * Copied: the title, the description, the document, the five boss conditions, the season tag,
     * and the video. Nothing is added to the copy (spec 11.1). Not copied: the score, the clear time, the
     * draft, and so not the likes, which belong to the source's row. The parties' clear times are taken
     * out of the copied document too (spec 6.3 "Clear time per party").
     *
     * The stored document is copied as stored, not checked again: an old one that the validator of
     * today would refuse forks too, and the fork's next save checks it (plan section 6.1). One that
     * names card pictures is written again with the IDs of the member's copies (Step 14b, card
     * pictures plan 7; [CardPictures.copyForFork]). It is
     * read once, with the strict mapper ([StoredTacticJson]), for the party summary, which is made
     * by the same rule as a save's. One that does not read back cannot be forked: a 500, as its read
     * is. The source is read `for key share`: its delete waits for the insert that points at
     * it, and a visibility change, a save or a like does not.
     */
    @Transactional
    fun fork(
        publicId: String,
        viewer: Viewer,
    ): ForkTacticResponse {
        if (!isPublicId(publicId)) throw notFound()
        val source =
            dsl
                .selectFrom(TACTICS)
                .where(TACTICS.PUBLIC_ID.eq(publicId))
                .forKeyShare()
                .fetchOne() ?: throw notFound()
        val access =
            TacticAccess(
                authorId = source.authorId!!,
                visibility = tacticCode(source.visibility, { Visibility.fromCode(it) }),
                hiddenAt = source.hiddenAt?.toInstant(),
            )
        if (!TacticRules.canRead(access, viewer)) throw notFound()
        if (access.hiddenAt != null) throw TacticException(TacticProblemCode.TACTIC_HIDDEN)
        // One that no longer reads back is a 500 whose exception holds no content, as in the read.
        val document = StoredTacticJson.readDocument(source.document!!.data(), publicId)

        val now = clock.now().atOffset(ZoneOffset.UTC)
        val forkPublicId = newPublicId()
        val id =
            dsl
                .insertInto(TACTICS)
                .set(TACTICS.PUBLIC_ID, forkPublicId)
                .set(TACTICS.AUTHOR_ID, viewer.memberId)
                .set(TACTICS.TITLE, source.title)
                .set(TACTICS.DESCRIPTION, source.description)
                .set(TACTICS.BOSS_KEY, source.bossKey)
                .set(TACTICS.CONTENT, source.content)
                .set(TACTICS.TERRAIN, source.terrain)
                .set(TACTICS.ARMOR_TYPE, source.armorType)
                .set(TACTICS.DIFFICULTY, source.difficulty)
                .set(TACTICS.SEASON_ID, source.seasonId)
                .set(TACTICS.VIDEO_URL, source.videoUrl)
                .set(TACTICS.VISIBILITY, Visibility.PRIVATE.code)
                .set(TACTICS.IS_FORK, true)
                .set(TACTICS.FORKED_FROM_ID, source.id)
                // The stored value itself, not the document read back and written again.
                .set(TACTICS.DOCUMENT, source.document)
                .set(TACTICS.DOCUMENT_SCHEMA_VERSION, source.documentSchemaVersion)
                .set(TACTICS.REVISION, 0L)
                .set(TACTICS.CREATED_AT, now)
                .set(TACTICS.UPDATED_AT, now)
                .returningResult(TACTICS.ID)
                .fetchSingle()
                .value1()!!
        // Party clear times are not copied, as the cover's is not (spec 6.3 "Clear time per party").
        val timeless =
            if (document.parties.none { it.clearTime != null }) {
                document
            } else {
                document.copy(parties = document.parties.map { it.copy(clearTime = null) })
            }
        // Card pictures are copied into rows of the member, and the copy names the new IDs (plan 7).
        val (copied, droppedPictures) = pictures.copyForFork(source.id!!, id, viewer.memberId, timeless)
        val rewritten = copied ?: timeless.takeIf { it !== document }
        if (rewritten != null) {
            dsl
                .update(TACTICS)
                .set(TACTICS.DOCUMENT, JSON.valueOf(TacticJson.mapper.writeValueAsString(rewritten)))
                .where(TACTICS.ID.eq(id))
                .execute()
        }
        summaries.replace(id, PartySummaries.from(document))
        return ForkTacticResponse(forkPublicId, 0, droppedPictures)
    }

    /** `GET /tactics/{publicId}/edit`: revision, content and draft from one row, for the author. */
    @Transactional(readOnly = true)
    fun readForEdit(
        publicId: String,
        viewer: Viewer,
    ): TacticEditResponse {
        val tactic = authorsTactic(publicId, viewer)
        val content = contentOf(tactic)
        return TacticEditResponse(
            publicId = tactic.publicId,
            revision = tactic.revision,
            visibility = tactic.visibility,
            hidden = tactic.hiddenAt != null,
            hiddenReason = tactic.hiddenAt?.let { tactic.hiddenReason },
            pictureRemovals = pictures.removalsOf(tactic.id!!),
            tactic = content,
            updatedAt = tactic.updatedAt,
            exTags = exTagsOf(content.document),
            // The draft's pending pictures too: the editor opens on the draft.
            pictures =
                pictures.sideMap(
                    tactic.id!!,
                    CardPictures.idsOf(content.document) + CardPictures.idsInDraft(tactic.draft),
                ),
            draft = tactic.draft,
            draftSavedAt = tactic.draftSavedAt,
        )
    }

    /**
     * `PUT /tactics/{publicId}`: the whole content again (plan step 6, section 6, steps 1 to 9).
     * The first read locks the row ([TacticRepository.findLockedByPublicId]), so the revision and
     * the visibility it holds stay until the commit: a visibility change in progress is waited for
     * and its result is what the publish condition sees. Then the revision the screen read is
     * compared, the content is checked, the row is flushed (checking the revision once more in
     * SQL) and only then is the party summary written.
     */
    @Transactional
    fun save(
        publicId: String,
        viewer: Viewer,
        request: SaveTacticRequest,
    ): SaveTacticResponse {
        val tactic = authorsTactic(publicId, viewer, lock = true)
        requireRevision(tactic, request.revision)
        // The title is settled before the checks, so the publish condition sees the stored name:
        // an emptied one filled, the old boss's temporary name renamed after a boss change. With
        // an unknown boss an empty title stays empty and the boss is refused.
        val content =
            request.tactic.let {
                it.copy(
                    title = savedTitle(it.title, tactic.bossKey, it.bossKey) ?: it.title,
                    document = withoutBlankClearTimes(it.document),
                )
            }
        // The card pictures after the rest (spec 6.5-14): it locks the pictures the document names.
        val pictureCheck = pictures.checkSave(tactic.id!!, viewer.memberId, content.document, "/tactic/document")
        val errors = validator.validateSave(content, tactic.visibility) + pictureCheck.errors
        if (errors.isNotEmpty()) {
            throw TacticException(TacticProblemCode.TACTIC_REJECTED, errors.take(TacticLimits.ERRORS))
        }

        tactic.title = content.title
        tactic.description = content.description
        tactic.bossKey = content.bossKey
        tactic.content = content.content
        tactic.terrain = content.terrain
        tactic.armorType = content.armorType
        tactic.difficulty = content.difficulty
        tactic.seasonId = content.seasonId
        tactic.videoUrl = content.videoUrl
        tactic.score = content.score
        // Without the removed pictures (plan 3.1).
        tactic.document = pictureCheck.document
        tactic.documentSchemaVersion = CURRENT_SCHEMA_VERSION
        // A save never reads the stored draft: what the screen sent is the content now.
        tactic.draft = null
        tactic.draftSavedAt = null
        tactic.updatedAt = clock.now()

        flush(tactic)
        pictures.attach(tactic.id!!, pictureCheck.kept)
        summaries.replace(tactic.id!!, PartySummaries.from(pictureCheck.document))
        return SaveTacticResponse(tactic.revision, tactic.updatedAt, tactic.title, pictureCheck.dropped)
    }

    /**
     * `PUT /tactics/{publicId}/draft`: the screen's half-filled content, kept as a JSON object. It
     * raises the revision too, so that a late draft of another tab cannot overwrite newer work.
     * The content, `updated_at` and the summary stay. No lock: neither the title nor the document
     * changes, so the publish condition is not touched.
     */
    @Transactional
    fun saveDraft(
        publicId: String,
        viewer: Viewer,
        request: SaveDraftRequest,
    ): SaveDraftResponse {
        val tactic = authorsTactic(publicId, viewer)
        requireRevision(tactic, request.revision)
        val errors = TacticDraftCheck.errors(request.draft)
        if (errors.isNotEmpty()) throw TacticException(TacticProblemCode.DRAFT_REJECTED, errors)

        val now = clock.now()
        tactic.draft = request.draft
        tactic.draftSavedAt = now
        flush(tactic)
        return SaveDraftResponse(tactic.revision, now)
    }

    /**
     * `DELETE /tactics/{publicId}/draft` (spec 8, the editor's 버리기): the draft and its time
     * become null together (tactics_draft_pair_check) and the revision goes up by one, so a late
     * draft save of another tab cannot bring the draft back. The revision the screen read is
     * compared first, also when there is no draft. With no draft nothing is written and the
     * current revision is the answer. The content, `updated_at` and the summary stay. No lock,
     * as for the draft save.
     */
    @Transactional
    fun discardDraft(
        publicId: String,
        viewer: Viewer,
        revision: Long,
    ): DiscardDraftResponse {
        val tactic = authorsTactic(publicId, viewer)
        requireRevision(tactic, revision)
        if (tactic.draft == null && tactic.draftSavedAt == null) return DiscardDraftResponse(tactic.revision)

        tactic.draft = null
        tactic.draftSavedAt = null
        flush(tactic)
        return DiscardDraftResponse(tactic.revision)
    }

    /**
     * `PATCH /tactics/{publicId}/visibility` (plan step 11, section 3). The row is locked first
     * (`for no key update`, so that a like's foreign key check does not wait), then the stored
     * content is checked: a title, and a party with a student (a row of the party summary). The
     * draft is not looked at. The revision and `updated_at` stay. `published_at` is set the first
     * time the tactic becomes public and never changed after that. The author may change a hidden
     * tactic too (spec 11.4). jOOQ: the document is not read.
     */
    @Transactional
    fun changeVisibility(
        publicId: String,
        viewer: Viewer,
        visibility: Visibility,
    ): VisibilityResponse {
        if (!isPublicId(publicId)) throw notFound()
        val row =
            dsl
                .select(
                    TACTICS.ID,
                    TACTICS.AUTHOR_ID,
                    TACTICS.VISIBILITY,
                    TACTICS.HIDDEN_AT,
                    TACTICS.TITLE,
                    TACTICS.PUBLISHED_AT,
                ).from(TACTICS)
                .where(TACTICS.PUBLIC_ID.eq(publicId))
                .forNoKeyUpdate()
                .fetchOne() ?: throw notFound()
        val id = row.get(TACTICS.ID)!!
        val access =
            TacticAccess(
                authorId = row.get(TACTICS.AUTHOR_ID)!!,
                visibility = tacticCode(row.get(TACTICS.VISIBILITY), { Visibility.fromCode(it) }),
                hiddenAt = row.get(TACTICS.HIDDEN_AT)?.toInstant(),
            )
        requireAuthor(access, viewer)
        if (visibility != Visibility.PRIVATE) {
            // Only the publish condition: 시작 체력 is checked on a save (Q17), so a tactic saved
            // before it may still change its visibility without it.
            // A statement after the lock: it sees the summary of a save that was waited for.
            val hasStudents = dsl.fetchExists(TACTIC_PARTIES, TACTIC_PARTIES.TACTIC_ID.eq(id))
            val errors = publishConditionErrors(row.get(TACTICS.TITLE)!!, hasStudents)
            if (errors.isNotEmpty()) throw TacticException(TacticProblemCode.TACTIC_REJECTED, errors)
        }

        val publishedAt =
            row.get(TACTICS.PUBLISHED_AT)
                ?: if (visibility == Visibility.PUBLIC) clock.now().atOffset(ZoneOffset.UTC) else null
        dsl
            .update(TACTICS)
            .set(TACTICS.VISIBILITY, visibility.code)
            .set(TACTICS.PUBLISHED_AT, publishedAt)
            .where(TACTICS.ID.eq(id))
            .execute()
        return VisibilityResponse(visibility, publishedAt?.toInstant())
    }

    /**
     * `DELETE /tactics/{publicId}`: read with jOOQ, without the document, so the author can delete
     * a tactic whose stored document no longer reads back. The database removes the summary and
     * empties the original of its forks (spec 6.6).
     */
    @Transactional
    fun delete(
        publicId: String,
        viewer: Viewer,
    ) {
        val id = authorsTacticId(publicId, viewer)
        // Marked removed before the row goes and empties their link (plan 3.4, spec 6.6).
        pictures.removeOfTactic(id)
        dsl.deleteFrom(TACTICS).where(TACTICS.ID.eq(id)).execute()
    }

    /**
     * The row ID of the tactic of [publicId] when [viewer] wrote it, read with jOOQ without the
     * document: 403 or 404 as for any write ([requireAuthor]). The delete and the card picture
     * upload use it.
     */
    @Transactional(readOnly = true)
    fun authorsTacticId(
        publicId: String,
        viewer: Viewer,
    ): Long {
        if (!isPublicId(publicId)) throw notFound()
        val row =
            dsl
                .select(TACTICS.ID, TACTICS.AUTHOR_ID, TACTICS.VISIBILITY, TACTICS.HIDDEN_AT)
                .from(TACTICS)
                .where(TACTICS.PUBLIC_ID.eq(publicId))
                .fetchOne() ?: throw notFound()
        val access =
            TacticAccess(
                authorId = row.get(TACTICS.AUTHOR_ID)!!,
                visibility = tacticCode(row.get(TACTICS.VISIBILITY), { Visibility.fromCode(it) }),
                hiddenAt = row.get(TACTICS.HIDDEN_AT)?.toInstant(),
            )
        requireAuthor(access, viewer)
        return row.get(TACTICS.ID)!!
    }

    /**
     * The tactic of [publicId] through JPA, when [viewer] wrote it (save step 1 to 3). With
     * [lock] the read also locks the row, and it is the transaction's only read of it.
     */
    private fun authorsTactic(
        publicId: String,
        viewer: Viewer,
        lock: Boolean = false,
    ): Tactic {
        if (!isPublicId(publicId)) throw notFound()
        val found =
            namingTactic(publicId) {
                if (lock) tactics.findLockedByPublicId(publicId) else tactics.findByPublicId(publicId)
            }
        val tactic = found ?: throw notFound()
        requireAuthor(tactic.access(), viewer)
        return tactic
    }

    /**
     * Only the author writes, hidden or not (spec 11.4). Anyone else gets 403 when they may read
     * the tactic and 404 when they may not: a tactic they cannot see does not show by its 403.
     */
    private fun requireAuthor(
        access: TacticAccess,
        viewer: Viewer,
    ) {
        if (access.authorId == viewer.memberId) return
        throw if (TacticRules.canRead(access, viewer)) TacticException(TacticProblemCode.NOT_AUTHOR) else notFound()
    }

    private fun requireRevision(
        tactic: Tactic,
        revision: Long,
    ) {
        if (revision != tactic.revision) {
            throw TacticException(TacticProblemCode.REVISION_CONFLICT, currentRevision = tactic.revision)
        }
    }

    /**
     * `update ... where id = ? and revision = N`. When another transaction changed the row since it
     * was read, no row matches: 409, without a current revision (it is not known here). Only the
     * draft save can meet that: the save holds the row locked from its read on.
     */
    private fun flush(tactic: Tactic) {
        try {
            // The flush copies the JSON values through the format mapper too (Hibernate's deepCopy).
            namingTactic(tactic.publicId) { tactics.saveAndFlush(tactic) }
        } catch (_: ObjectOptimisticLockingFailureException) {
            throw TacticException(TacticProblemCode.REVISION_CONFLICT)
        }
    }

    /**
     * Runs a JPA call of tactic [publicId] and names the tactic in a failure to read a stored JSON
     * value ([StoredJsonFormatMapper] does not know it). Still no cause: only the kind and the path.
     */
    private inline fun <T> namingTactic(
        publicId: String,
        block: () -> T,
    ): T =
        try {
            block()
        } catch (error: UnreadableStoredJsonException) {
            throw error.ofTactic(publicId)
        }

    /** An emptied party clear time has no key, never "" (spec 6.3 "Clear time per party"). */
    private fun withoutBlankClearTimes(document: TacticDocument): TacticDocument =
        document.copy(
            parties = document.parties.map { if (it.clearTime?.isBlank() == true) it.copy(clearTime = null) else it },
        )

    private fun contentOf(tactic: Tactic): TacticContent =
        TacticContent(
            title = tactic.title,
            description = tactic.description,
            bossKey = tactic.bossKey,
            content = tactic.content,
            terrain = tactic.terrain,
            armorType = tactic.armorType,
            difficulty = tactic.difficulty,
            seasonId = tactic.seasonId,
            videoUrl = tactic.videoUrl,
            score = tactic.score,
            document = tactic.document,
        )

    /**
     * The gimmicks the document's blocks and targets point at, switched-off ones included: a
     * tactic that uses one still shows its name (spec 6.2).
     */
    private fun gimmicksOf(document: TacticDocument): List<TacticGimmick> =
        dsl.tacticGimmicks(gimmickIdsOf(blocksOf(document)).toSet())

    /** The EX step tags the document's `ex` blocks name, switched-off ones included (spec 8). */
    private fun exTagsOf(document: TacticDocument): List<StudentExTag> =
        dsl.tacticExTags(exTagIdsOf(blocksOf(document)).toSet())

    /**
     * The students the document's members, start skills, blocks and student targets point at, in id
     * order, each once. The validator only checks that a block's or target's student exists, not
     * that it is a member, so all of them are gathered.
     */
    private fun studentsOf(document: TacticDocument): List<TacticStudent> {
        val ids =
            document.parties.flatMap { party -> party.members.map { it.studentId } + party.startSkills } +
                studentIdsOf(blocksOf(document))
        return dsl.tacticStudents(ids.toSet(), assets)
    }

    /** The read response's [TacticForkedFrom], from the row joined with [ORIGINAL]. */
    private fun forkedFromOf(
        row: Record,
        viewer: Viewer?,
    ): TacticForkedFrom? {
        if (!row.get(TACTICS.IS_FORK)!!) return null
        // Null when the original was deleted: the join found nothing.
        val originalId = row.get(ORIGINAL.PUBLIC_ID) ?: return TacticForkedFrom(false, null, null)
        val original =
            TacticAccess(
                authorId = row.get(ORIGINAL.AUTHOR_ID)!!,
                visibility = tacticCode(row.get(ORIGINAL.VISIBILITY), { Visibility.fromCode(it) }),
                hiddenAt = row.get(ORIGINAL.HIDDEN_AT)?.toInstant(),
            )
        return if (TacticRules.originalShown(original, viewer)) {
            TacticForkedFrom(true, originalId, row.get(ORIGINAL.TITLE)!!)
        } else {
            TacticForkedFrom(false, null, null)
        }
    }

    private fun blocksOf(document: TacticDocument): List<Block> =
        document.parties
            .flatMap { it.steps }
            .filterIsInstance<Step.Card>()
            .flatMap { it.blocks }

    /** 128 random bits, base64url without padding: 22 characters. */
    private fun newPublicId(): String {
        val bytes = ByteArray(16)
        random.nextBytes(bytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    private fun notFound() = TacticException(TacticProblemCode.TACTIC_NOT_FOUND)

    companion object {
        /** A fork's original, joined to the fork in the read. */
        private val ORIGINAL = TACTICS.`as`("original")

        /** The global season row that points at the tag's Japanese row, joined in the read. */
        private val GLOBAL_PARTNER = SEASONS.`as`("global_partner")

        /** A public ID's form. Anything else is not found without a query. */
        private val PUBLIC_ID = Regex("^[A-Za-z0-9_-]{22}$")

        fun isPublicId(value: String): Boolean = PUBLIC_ID.matches(value)
    }
}
