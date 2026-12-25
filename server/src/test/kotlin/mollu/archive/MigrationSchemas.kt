package mollu.archive

import org.flywaydb.core.Flyway
import org.junit.jupiter.api.ClassDescriptor
import org.junit.jupiter.api.ClassOrderer
import org.junit.jupiter.api.ClassOrdererContext
import java.sql.Connection
import java.sql.SQLException
import javax.sql.DataSource

/**
 * The schemas of the migration tests (`V*MigrationTest`), shared by the whole run. Migrating a
 * schema from empty creates and drops hundreds of relations, so a test does not get a new one: it
 * takes a clean schema at the version it needs, and a test that leaves it clean gives it back,
 * where the next test migrates it further. A schema that is not given back (a failed test, or one
 * whose rows cannot be undone) stays out of use. All of them are named after the run's schema and
 * dropped with it (TestDatabase).
 *
 * Clean means as the migrations alone leave it: a test that gives a schema back has had its rows
 * removed, and [giveBack] empties every table the migrations do not fill and puts its sequences
 * back at the start. A test that changed the rows the migrations put in ([SEEDED]) undoes that
 * itself before it gives the schema back.
 */
object MigrationSchemas {
    /** The tables migrations fill on an empty schema; [giveBack] leaves their rows alone. */
    private val SEEDED = listOf("flyway_schema_history", "app_settings", "ui_icons", "gimmicks", "operation_flags")

    /**
     * A schema in the pool at [version]. [byMigrations]: the migrations themselves brought it there
     * (its last holder did not migrate it), so [migrated] can hand it out at that version.
     */
    private class Shared(
        val schema: String,
        val version: Int,
        val byMigrations: Boolean,
    )

    private val pool = mutableListOf<Shared>()

    /** The version each schema in use was handed out at. */
    private val inUse = mutableMapOf<String, Int>()
    private var made = 0
    private var latest: Int? = null

    /** A clean schema at [version], for a test that fills it and migrates it on itself. */
    @Synchronized
    fun base(
        dataSource: DataSource,
        version: String,
    ): String = take(dataSource, version.toInt(), byMigrations = false)

    /**
     * A clean schema that the migrations themselves brought to [version] (null: the latest), for a
     * test that checks what they made: never one at [version] that another test migrated there.
     */
    @Synchronized
    fun migrated(
        dataSource: DataSource,
        version: String? = null,
    ): String = take(dataSource, version?.toInt() ?: latest(dataSource), byMigrations = true)

    /**
     * Empties [schema] back to what the migrations alone leave and puts it back in the pool. Call it
     * last in a test, after the test has undone its changes to the [SEEDED] tables.
     */
    @Synchronized
    fun giveBack(
        dataSource: DataSource,
        schema: String,
    ) {
        val handedOutAt = checkNotNull(inUse.remove(schema)) { "$schema is not in use" }
        val version =
            dataSource.connection.use { c ->
                empty(c, schema)
                version(c, schema)
            }
        pool += Shared(schema, version, byMigrations = version == handedOutAt)
    }

    private fun take(
        dataSource: DataSource,
        target: Int,
        byMigrations: Boolean,
    ): String {
        val shared =
            pool
                .filter { it.version < target || (it.version == target && (it.byMigrations || !byMigrations)) }
                .maxByOrNull { it.version }
        val schema =
            if (shared != null) {
                pool -= shared
                shared.schema
            } else {
                "${TestDatabase.schema}_m${++made}"
            }
        Flyway
            .configure()
            .dataSource(dataSource)
            .schemas(schema)
            .defaultSchema(schema)
            .target(target.toString())
            .load()
            .migrate()
        inUse[schema] = target
        return schema
    }

    /** The run's schema, which Spring migrated to the latest version. */
    private fun latest(dataSource: DataSource): Int =
        latest ?: dataSource.connection.use { version(it, TestDatabase.schema) }.also { latest = it }

    private fun version(
        c: Connection,
        schema: String,
    ): Int =
        c
            .createStatement()
            .executeQuery(
                "select version from \"$schema\".flyway_schema_history where success and version is not null " +
                    "order by installed_rank desc limit 1",
            ).use { rs ->
                rs.next()
                rs.getString(1).toInt()
            }

    private fun empty(
        c: Connection,
        schema: String,
    ) {
        val tables =
            c
                .prepareStatement(
                    "select table_name from information_schema.tables " +
                        "where table_schema = ? and table_type = 'BASE TABLE'",
                ).use { s ->
                    s.setString(1, schema)
                    s.executeQuery().use { rs ->
                        generateSequence { if (rs.next()) rs.getString(1) else null }.toList()
                    }
                } - SEEDED.toSet()
        // A table another one still points at fails to empty; each pass empties at least the tables
        // nothing left points at, so as many passes as tables always do.
        var left = tables
        repeat(tables.size) {
            left =
                left.filter { table ->
                    try {
                        c.createStatement().use { it.executeUpdate("delete from \"$schema\".\"$table\"") }
                        false
                    } catch (_: SQLException) {
                        true
                    }
                }
        }
        check(left.isEmpty()) { "$schema: could not empty $left" }

        val seeded = SEEDED.joinToString { "'$it'" }
        val sequences =
            c
                .prepareStatement(
                    "select s.seqrelid::regclass::text, s.seqstart from pg_sequence s " +
                        "join pg_class q on q.oid = s.seqrelid " +
                        "join pg_depend d on d.classid = 'pg_class'::regclass and d.objid = q.oid " +
                        "and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i') " +
                        "join pg_class t on t.oid = d.refobjid " +
                        "where q.relnamespace = cast(? as regnamespace) and t.relname not in ($seeded)",
                ).use { s ->
                    s.setString(1, "\"$schema\"")
                    s.executeQuery().use { rs ->
                        generateSequence { if (rs.next()) rs.getString(1) to rs.getLong(2) else null }.toList()
                    }
                }
        // As a new schema has them: nothing handed out yet.
        c.prepareStatement("select setval(cast(? as regclass), ?, false)").use { s ->
            for ((sequence, start) in sequences) {
                s.setString(1, sequence)
                s.setLong(2, start)
                s.executeQuery().close()
            }
        }
    }
}

/**
 * Runs the migration tests first and in version order, so that each one finds a shared schema
 * ([MigrationSchemas]) at or below its version instead of migrating a new one from empty. The
 * other test classes keep their order. Set in junit-platform.properties.
 */
class MigrationTestOrder : ClassOrderer {
    override fun orderClasses(context: ClassOrdererContext) {
        @Suppress("UNCHECKED_CAST")
        (context.classDescriptors as MutableList<ClassDescriptor>).sortBy { version(it.testClass) }
    }

    private fun version(testClass: Class<*>): Int =
        Regex("V(\\d+)MigrationTest")
            .matchEntire(testClass.simpleName)
            ?.groupValues
            ?.get(1)
            ?.toInt() ?: Int.MAX_VALUE
}
