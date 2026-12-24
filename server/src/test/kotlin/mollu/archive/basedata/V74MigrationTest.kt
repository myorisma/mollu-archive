package mollu.archive.basedata

import mollu.archive.TestDatabase
import mollu.archive.jooq.tables.references.EVENT_CURRENCIES
import org.flywaydb.core.Flyway
import org.jooq.SQLDialect
import org.jooq.impl.DSL
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.datasource.DataSourceTransactionManager
import org.springframework.jdbc.datasource.SingleConnectionDataSource
import org.springframework.jdbc.datasource.TransactionAwareDataSourceProxy
import javax.sql.DataSource
import kotlin.test.assertEquals

/**
 * V74 (spec 11.1 "Exception: event currency names"): the names are on. A schema migrated from
 * empty has no `game_text_hidden` `currencies` row, so its first import stores the names.
 */
class V74MigrationTest : BaseDataDbTest() {
    @Autowired
    lateinit var dataSource: DataSource

    private val migrated = "${TestDatabase.schema}_v74_currencies"

    private fun migrate() {
        Flyway
            .configure()
            .dataSource(dataSource)
            .schemas(migrated)
            .defaultSchema(migrated)
            .load()
            .migrate()
    }

    @AfterEach
    fun dropSchema() {
        dataSource.connection.use { it.createStatement().execute("drop schema if exists $migrated cascade") }
    }

    @Test
    fun `after the migrations no currencies flag is left`() {
        migrate()

        val scopes =
            dataSource.connection.use { c ->
                val result =
                    c.createStatement().executeQuery(
                        "select scope from $migrated.operation_flags " +
                            "where flag = '$GAME_TEXT_HIDDEN' and scope = '$CURRENCIES_SCOPE'",
                    )
                buildList { while (result.next()) add(result.getString(1)) }
            }
        assertEquals(emptyList(), scopes)
    }

    @Test
    fun `the first import after the migrations stores the currency names`() {
        migrate()

        // One connection on the migrated schema: the generated tables carry no schema name.
        val connection = dataSource.connection.apply { setSchema(migrated) }
        val single = SingleConnectionDataSource(connection, true)
        try {
            val fresh = DSL.using(TransactionAwareDataSourceProxy(single), SQLDialect.POSTGRES)
            assertEquals(migrated, fresh.fetchValue("select current_schema()"), "the import uses the migrated schema")
            val properties = importProperties.copy(corrections = NO_CORRECTIONS)
            BaseDataImporter(fresh, DataSourceTransactionManager(single), properties).run(ImportTrigger.COMMAND)

            val names =
                fresh
                    .select(EVENT_CURRENCIES.NAME)
                    .from(EVENT_CURRENCIES)
                    .orderBy(EVENT_CURRENCIES.ITEM_ID)
                    .fetch(EVENT_CURRENCIES.NAME)
            assertEquals(listOf("가짜 재화 하나", "가짜 재화 둘"), names)
        } finally {
            connection.close()
        }
    }
}
