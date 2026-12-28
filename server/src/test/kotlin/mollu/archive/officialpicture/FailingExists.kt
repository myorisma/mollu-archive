package mollu.archive.officialpicture

import org.jooq.DSLContext
import org.jooq.ExecuteContext
import org.jooq.ExecuteListener
import org.jooq.exception.DataAccessException
import org.jooq.impl.DSL
import org.jooq.impl.DefaultExecuteListenerProvider

/** [dsl] whose `select exists(…)` queries fail, as the database would, for the end-of-run look. */
fun failingExists(dsl: DSLContext): DSLContext =
    DSL.using(
        dsl.configuration().derive(
            DefaultExecuteListenerProvider(
                object : ExecuteListener {
                    override fun executeStart(ctx: ExecuteContext) {
                        if (ctx.sql()?.trimStart()?.startsWith("select exists") == true) {
                            throw DataAccessException("made up")
                        }
                    }
                },
            ),
        ),
    )
