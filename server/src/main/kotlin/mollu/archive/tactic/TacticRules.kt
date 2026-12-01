package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.Viewer
import org.jooq.Condition
import org.jooq.impl.DSL
import java.time.Instant

/** The columns the read rule looks at, from a JPA row or a jOOQ record. */
data class TacticAccess(
    val authorId: Long,
    val visibility: Visibility,
    val hiddenAt: Instant?,
)

/**
 * Who may read a tactic (spec 3.3, 11.4; plan step 6, section 8). The one place of the rule, in
 * Kotlin for a row already read ([canRead]: the writes' 403 or 404, the fork) and as a jOOQ
 * condition for a query ([readableBy]: the read of one tactic, the likes and bookmarks, step 11's
 * lists). Test 7 holds both to one table.
 *
 * - The author reads their own tactic always, hidden or not.
 * - Anyone reads a tactic shared by link or in public unless it is hidden.
 * - An admin reads shared tactics even when hidden, but not another member's private one.
 */
object TacticRules {
    fun canRead(
        tactic: TacticAccess,
        viewer: Viewer?,
    ): Boolean =
        viewer?.memberId == tactic.authorId ||
            (tactic.visibility != Visibility.PRIVATE && (tactic.hiddenAt == null || viewer?.isAdmin == true))

    /** [canRead] as a condition on [TACTICS]. */
    fun readableBy(viewer: Viewer?): Condition {
        val shared = TACTICS.VISIBILITY.ne(Visibility.PRIVATE.code)
        val sharedAndSeen = if (viewer?.isAdmin == true) shared else shared.and(notHidden)
        return if (viewer == null) sharedAndSeen else DSL.or(TACTICS.AUTHOR_ID.eq(viewer.memberId), sharedAndSeen)
    }

    /**
     * A fork's link to its original shows the original's ID and title (spec 4.1, plan step 11,
     * section 6.2) only when it is public and not hidden, or when the viewer wrote it. Narrower than
     * [canRead] on purpose: a tactic shared by link must not spread its address through its forks,
     * and an admin is no exception.
     */
    fun originalShown(
        original: TacticAccess,
        viewer: Viewer?,
    ): Boolean =
        viewer?.memberId == original.authorId ||
            (original.visibility == Visibility.PUBLIC && original.hiddenAt == null)

    /** Not hidden. Step 11's lists and step 12's statistics take it from here. */
    val notHidden: Condition = TACTICS.HIDDEN_AT.isNull

    /**
     * In the public list (plan step 11, section 4): what a visitor may read, of the public ones
     * only. The same for every viewer: an admin does not find hidden ones there.
     *
     * `public` is written into the SQL, not bound: with it and [notHidden] in the text,
     * PostgreSQL can always use the list's partial index (V9). Declared after [notHidden], which
     * it reads.
     */
    val listed: Condition = readableBy(null).and(TACTICS.VISIBILITY.eq(DSL.inline(Visibility.PUBLIC.code)))
}
