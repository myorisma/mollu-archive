package mollu.archive

import org.springframework.core.io.support.PathMatchingResourcePatternResolver

/**
 * The Flyway migrations on the classpath (`db/migration/V<n>__*.sql` and the Kotlin ones compiled to
 * `db/migration/V<n>__*.class`), so the tests that look at
 * the applied versions need no change when a migration is added.
 */
object MigrationFiles {
    private val FILE_NAME = Regex("""^V(\d+)__[^$]+\.(sql|class)$""")

    /** The versions of the migration files, smallest first. */
    val versions: List<Int> by lazy {
        PathMatchingResourcePatternResolver()
            .getResources("classpath*:db/migration/V*__*")
            .mapNotNull { resource ->
                resource.filename
                    ?.let { FILE_NAME.find(it) }
                    ?.groupValues
                    ?.get(1)
                    ?.toInt()
            }.sorted()
    }

    /** The largest version, which the database reaches after the migrations. */
    val latest: Int get() = versions.last()
}
