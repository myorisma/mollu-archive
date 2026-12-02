package mollu.archive

import jakarta.persistence.EntityManager
import org.jooq.DSLContext
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.jdbc.core.simple.JdbcClient
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The pieces that share one database connection start together and point at the test database. */
@SpringBootTest
class DatabaseSetupTest {
    @Autowired
    lateinit var jdbc: JdbcClient

    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var entityManager: EntityManager

    @Test
    fun `tests run as the test role in the test database and in this run's schema`() {
        val row =
            jdbc
                .sql("select current_database() as db, current_user as role, current_schema() as schema")
                .query()
                .singleRow()

        assertEquals(TestDatabase.databaseName, row["db"])
        assertEquals(TestDatabase.user, row["role"])
        assertEquals(TestDatabase.schema, row["schema"])
        assertTrue(TestDatabase.schema.startsWith(TestDatabase.SCHEMA_PREFIX))
    }

    @Test
    fun `flyway applied the baseline in this run's schema`() {
        val versions =
            jdbc
                .sql(
                    """
                    select version from flyway_schema_history
                    where success and version is not null
                    order by installed_rank
                    """.trimIndent(),
                ).query(String::class.java)
                .list()

        // Every migration, from 1 with no gap, as the files on the classpath number them.
        val files = MigrationFiles.versions
        assertEquals((1..files.size).toList(), files)
        assertEquals(files.map { it.toString() }, versions)
    }

    @Test
    fun `jooq and jpa use the same schema`() {
        assertEquals(TestDatabase.schema, dsl.fetchValue("select current_schema()"))
        assertEquals(
            TestDatabase.schema,
            entityManager.createNativeQuery("select current_schema()").singleResult,
        )
    }
}
