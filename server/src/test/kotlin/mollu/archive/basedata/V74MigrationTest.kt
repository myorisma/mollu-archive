package mollu.archive.basedata

import mollu.archive.MigrationSchemas
import mollu.archive.jooq.tables.references.EVENT_CURRENCIES
import org.jooq.SQLDialect
import org.jooq.impl.DSL
import org.junit.jupiter.api.MethodOrderer
import org.junit.jupiter.api.Order
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestMethodOrder
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.datasource.DataSourceTransactionManager
import org.springframework.jdbc.datasource.SingleConnectionDataSource
import org.springframework.jdbc.datasource.TransactionAwareDataSourceProxy
import javax.sql.DataSource
import kotlin.test.assertEquals

/**
 * V74 (spec 11.1 "Exception: event currency names"): the names are on. A schema migrated from
 * empty has no `game_text_hidden` `currencies` row, so its first import stores the names. The
 * import's rows are not undone, so that test goes last and keeps its schema (MigrationSchemas).
 */
@TestMethodOrder(MethodOrderer.OrderAnnotation::class)
class V74MigrationTest : BaseDataDbTest() {
    @Autowired
    lateinit var dataSource: DataSource

    private lateinit var migrated: String

    @Test
    @Order(1)
    fun `after the migrations no currencies flag is left`() {
        migrated = MigrationSchemas.migrated(dataSource)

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
        MigrationSchemas.giveBack(dataSource, migrated)
    }

    @Test
    @Order(2)
    fun `the first import after the migrations stores the currency names`() {
        migrated = MigrationSchemas.migrated(dataSource)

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
