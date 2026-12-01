package mollu.archive.tactic

import jakarta.persistence.Column
import jakarta.persistence.Convert
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.LockModeType
import jakarta.persistence.Table
import jakarta.persistence.Version
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.tactic.document.TacticDocument
import org.hibernate.annotations.JdbcTypeCode
import org.hibernate.type.SqlTypes
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Lock
import tools.jackson.databind.JsonNode
import java.time.Instant

/**
 * A tactic, table `tactics` of V5 (plan step 6, section 5 "JPA"). The save, the draft save and the
 * edit read go through it, so that [revision] is JPA's optimistic lock. The read of one tactic and
 * the delete use jOOQ (section 6); the party summary and the gimmicks have no entities.
 *
 * Both jsonb columns are read and written by the strict
 * [mollu.archive.tactic.document.TacticJson.mapper] ([TacticJsonColumnConfig]): a stored document
 * that the API would refuse does not read back either.
 *
 * Hibernate writes every updatable column in its UPDATE, changed or not. So the columns that other
 * paths change without raising the revision are kept out of it (section 5, review): the hiding
 * (step 14, jOOQ) and the original's `on delete set null` must survive a write that began before
 * them (the draft save takes no lock), and the visibility is changed by step 11's own update. The
 * author and the creation stay as made.
 */
@Entity
@Table(name = "tactics")
class Tactic(
    /** 128 random bits, base64url without padding: 22 characters. */
    @Column(name = "public_id", nullable = false, updatable = false, length = 22)
    var publicId: String,
    @Column(name = "author_id", nullable = false, updatable = false)
    var authorId: Long,
    @Column(name = "title", nullable = false)
    var title: String,
    @Column(name = "description", nullable = false)
    var description: String,
    /** The five boss conditions are fixed when the tactic is made (plan step 6, decision 2). */
    @Column(name = "boss_key", nullable = false, length = 32)
    var bossKey: String,
    @Convert(converter = ContentConverter::class)
    @Column(name = "content", nullable = false, length = 16)
    var content: Content,
    @Convert(converter = TerrainConverter::class)
    @Column(name = "terrain", nullable = false, length = 16)
    var terrain: Terrain,
    @Convert(converter = ArmorTypeConverter::class)
    @Column(name = "armor_type", nullable = false, length = 16)
    var armorType: ArmorType,
    @Convert(converter = DifficultyConverter::class)
    @Column(name = "difficulty", nullable = false, length = 16)
    var difficulty: Difficulty,
    /** Changed only by [TacticService.changeVisibility], with [publishedAt]. */
    @Convert(converter = VisibilityConverter::class)
    @Column(name = "visibility", nullable = false, updatable = false, length = 8)
    var visibility: Visibility,
    @Column(name = "is_fork", nullable = false, updatable = false)
    var isFork: Boolean,
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "document", nullable = false)
    var document: TacticDocument,
    /** Always [mollu.archive.tactic.document.CURRENT_SCHEMA_VERSION] when written. */
    @Column(name = "document_schema_version", nullable = false)
    var documentSchemaVersion: Int,
    /** JPA's version: every save and draft save raises it by one. A new tactic has 0. */
    @Version
    @Column(name = "revision", nullable = false)
    var revision: Long,
    @Column(name = "created_at", nullable = false, updatable = false)
    var createdAt: Instant,
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant,
) {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id")
    var id: Long? = null

    @Column(name = "season_id")
    var seasonId: Long? = null

    /** The original of a fork. The database sets it to null when the original is deleted. */
    @Column(name = "forked_from_id", updatable = false)
    var forkedFromId: Long? = null

    @Column(name = "video_url")
    var videoUrl: String? = null

    @Column(name = "original_author")
    var originalAuthor: String? = null

    @Column(name = "score")
    var score: Long? = null

    @Column(name = "clear_time_ms")
    var clearTimeMs: Int? = null

    /** The screen's half-filled content, a JSON object never read as a type (spec 6.5). */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "draft")
    var draft: JsonNode? = null

    /** Set together with [draft], cleared together with it (tactics_draft_pair_check). */
    @Column(name = "draft_saved_at")
    var draftSavedAt: Instant? = null

    /** Read only: hiding and unhiding are step 14's jOOQ updates and do not raise the revision. */
    @Column(name = "hidden_at", insertable = false, updatable = false)
    var hiddenAt: Instant? = null

    /** Read only, like [hiddenAt]. */
    @Column(name = "hidden_reason", insertable = false, updatable = false)
    var hiddenReason: String? = null

    /**
     * The first time the tactic was public, kept from then on; null when it never was. A public
     * tactic always has one (tactics_published_check). Changed with [visibility] only.
     */
    @Column(name = "published_at", updatable = false)
    var publishedAt: Instant? = null

    /** What the read rule looks at ([TacticRules.canRead]). */
    fun access(): TacticAccess = TacticAccess(authorId, visibility, hiddenAt)
}

interface TacticRepository : JpaRepository<Tactic, Long> {
    fun findByPublicId(publicId: String): Tactic?

    /**
     * [findByPublicId] that also locks the row until the transaction ends, as the save's first
     * read (plan step 11, section 3.2). On PostgreSQL Hibernate sends `for no key update`
     * (TacticVisibilityLockTest reads the statement), which a foreign key check, such as a like's
     * insert, does not wait for. It must be the first read of the row in the transaction:
     * Hibernate does not fill an entity it already holds again, so a lock taken after a plain read
     * would keep the values from before the wait. "Locked" is no part of the query's derivation.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    fun findLockedByPublicId(publicId: String): Tactic?
}
