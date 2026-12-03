package mollu.archive.assets

import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import org.jooq.Condition
import org.jooq.DSLContext
import org.jooq.impl.DSL

/**
 * The takedown flag (plan step 4, sections 6 and 8): an `operation_flags` row with flag
 * `assets_taken_down` whose `scope` is a key prefix. A prefix P is taken down when some row's
 * scope is a prefix of P; scope `''` covers every asset. This is the first fence: copy commands
 * read it before they start, before every request, and inside every update.
 */
object AssetTakedown {
    const val FLAG = "assets_taken_down"

    /**
     * A row covers [prefix]. `left(prefix, length(scope)) = scope` and not `like`, in which `_`
     * would be a wildcard.
     */
    fun covers(prefix: String): Condition =
        OPERATION_FLAGS.FLAG
            .eq(FLAG)
            .and(DSL.left(DSL.value(prefix), DSL.length(OPERATION_FLAGS.SCOPE)).eq(OPERATION_FLAGS.SCOPE))

    /** Whether the assets under [prefix] are taken down. One query. */
    fun isTakenDown(
        dsl: DSLContext,
        prefix: String,
    ): Boolean = dsl.fetchExists(DSL.selectOne().from(OPERATION_FLAGS).where(covers(prefix)))

    /** Which of [prefixes] are taken down, with one query for all of them. */
    fun takenDownOf(
        dsl: DSLContext,
        prefixes: Collection<String>,
    ): Set<String> {
        val scopes =
            dsl
                .select(
                    OPERATION_FLAGS.SCOPE,
                ).from(OPERATION_FLAGS)
                .where(OPERATION_FLAGS.FLAG.eq(FLAG))
                .fetch()
        return prefixes.filter { prefix -> scopes.any { prefix.startsWith(it.value1()!!) } }.toSet()
    }

    /** `not exists (…)` for an update that must not run once [prefix] is taken down. */
    fun notTakenDown(prefix: String): Condition =
        DSL.notExists(DSL.selectOne().from(OPERATION_FLAGS).where(covers(prefix)))
}
