package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_BOOKMARKS
import mollu.archive.jooq.tables.references.TACTIC_LIKES
import mollu.archive.security.AuthClock
import mollu.archive.security.Viewer
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.ZoneOffset

/**
 * Likes and bookmarks (spec 3.3, plan step 11, section 6.3), in jOOQ. Only on a tactic the viewer
 * may read ([TacticRules.readableBy]); any other is not found, as in the read. The viewer's own
 * tactic is no exception.
 *
 * Every call says what the viewer wants, not "toggle": the same request twice ends in the same
 * state. A `PUT` is `insert ... on conflict do nothing`, so a second one keeps the first time; a
 * `DELETE` of a row that is not there deletes nothing. Neither touches the tactic row: the
 * revision and `updated_at` stay.
 *
 * The tactic is read `for key share`. Its delete waits for the insert that points at it, instead
 * of breaking it with a foreign key error, and a save or a visibility change (`for no key update`)
 * does not wait for it.
 */
@Service
class TacticReactionService(
    private val dsl: DSLContext,
    private val clock: AuthClock,
) {
    /** `PUT` (`liked` true) or `DELETE` (false) `/tactics/{publicId}/like`, and the count after it. */
    @Transactional
    fun like(
        publicId: String,
        viewer: Viewer,
        liked: Boolean,
    ): LikeResponse {
        val id = readableId(publicId, viewer)
        if (liked) {
            dsl
                .insertInto(TACTIC_LIKES)
                .set(TACTIC_LIKES.USER_ID, viewer.memberId)
                .set(TACTIC_LIKES.TACTIC_ID, id)
                .set(TACTIC_LIKES.CREATED_AT, clock.now().atOffset(ZoneOffset.UTC))
                .onConflictDoNothing()
                .execute()
        } else {
            dsl
                .deleteFrom(TACTIC_LIKES)
                .where(TACTIC_LIKES.USER_ID.eq(viewer.memberId), TACTIC_LIKES.TACTIC_ID.eq(id))
                .execute()
        }
        // Counted when asked, as in the read: there is no count column to keep in step.
        return LikeResponse(liked, dsl.fetchCount(TACTIC_LIKES, TACTIC_LIKES.TACTIC_ID.eq(id)))
    }

    /** `PUT` (`bookmarked` true) or `DELETE` (false) `/tactics/{publicId}/bookmark`. */
    @Transactional
    fun bookmark(
        publicId: String,
        viewer: Viewer,
        bookmarked: Boolean,
    ): BookmarkResponse {
        val id = readableId(publicId, viewer)
        if (bookmarked) {
            dsl
                .insertInto(TACTIC_BOOKMARKS)
                .set(TACTIC_BOOKMARKS.USER_ID, viewer.memberId)
                .set(TACTIC_BOOKMARKS.TACTIC_ID, id)
                .set(TACTIC_BOOKMARKS.CREATED_AT, clock.now().atOffset(ZoneOffset.UTC))
                .onConflictDoNothing()
                .execute()
        } else {
            dsl
                .deleteFrom(TACTIC_BOOKMARKS)
                .where(TACTIC_BOOKMARKS.USER_ID.eq(viewer.memberId), TACTIC_BOOKMARKS.TACTIC_ID.eq(id))
                .execute()
        }
        return BookmarkResponse(bookmarked)
    }

    /** The row id of a tactic [viewer] may read, locked `for key share`, or not found. */
    private fun readableId(
        publicId: String,
        viewer: Viewer,
    ): Long {
        if (!TacticService.isPublicId(publicId)) throw TacticException(TacticProblemCode.TACTIC_NOT_FOUND)
        return dsl
            .select(TACTICS.ID)
            .from(TACTICS)
            .where(TACTICS.PUBLIC_ID.eq(publicId).and(TacticRules.readableBy(viewer)))
            .forKeyShare()
            .fetchOne()
            ?.value1()
            ?: throw TacticException(TacticProblemCode.TACTIC_NOT_FOUND)
    }
}
