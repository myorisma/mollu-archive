package mollu.archive.basedata

import mollu.archive.basedata.schaledb.OptionalFile
import mollu.archive.basedata.schaledb.SchaleDbFixtures
import mollu.archive.basedata.schaledb.SchaleDbSource
import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.DSLContext
import org.junit.jupiter.api.BeforeEach
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.transaction.PlatformTransactionManager

/**
 * Base of the tests that import into the test database (plan step 3, section 7). The import reads
 * the made-up SchaleDB files, the test corrections file, the test gimmick file and the test boss art
 * file (the real ones name bosses the made-up files do not have), no student aliases and no EX step tag file entries
 * (the real files name students they do not have); every test starts from empty base data tables.
 * Variant files are handed to the importer as a [SchaleDbSource].
 */
@SpringBootTest(
    properties = [
        "mollu.import.source=classpath:basedata/schaledb/",
        "mollu.import.corrections=classpath:basedata/corrections-test.json",
        "mollu.import.gimmicks=classpath:basedata/gimmicks-test.json",
        "mollu.import.student-aliases=classpath:basedata/student-aliases-none.json",
        "mollu.import.ex-tags=classpath:basedata/ex-tags-none.json",
        "mollu.import.boss-art=classpath:basedata/boss-art-test.json",
    ],
)
abstract class BaseDataDbTest {
    @Autowired
    lateinit var dsl: DSLContext

    @Autowired
    lateinit var importer: BaseDataImporter

    @Autowired
    lateinit var transactionManager: PlatformTransactionManager

    @Autowired
    lateinit var importProperties: ImportProperties

    @BeforeEach
    fun clearBaseData() {
        // operation_flags too: a takedown flag left by one test must not stop the copy in another.
        dsl.execute(
            "truncate table season_armor_types, seasons, boss_terrains, bosses, students, " +
                "base_data_corrections, import_runs, operation_flags, game_events, schedule_observations, " +
                "jp_only_time_attacks, schedule_entries, time_attack_rules, event_currencies, " +
                "enemy_stats, raid_enemies, raid_enemy_extra_stats, event_stages, reward_items, " +
                "multi_floor_raids, time_attack_steps " +
                "restart identity cascade",
        )
    }

    /** One run with the test settings; [source] replaces the default fixture folder. */
    fun runImport(source: SchaleDbSource? = null): ImportResult = importer.run(ImportTrigger.COMMAND, source)

    /** The `students` rows by ID, with `favor_alts` as a list so that two reads compare by value. */
    fun studentRows(): List<Map<String, Any?>> =
        dsl
            .selectFrom(STUDENTS)
            .orderBy(STUDENTS.ID)
            .fetch()
            .intoMaps()
            .map { row -> row.mapValues { (_, value) -> (value as? Array<*>)?.toList() ?: value } }

    /** The fixture files with some replaced by files from `variants/`. */
    fun variant(
        config: String? = null,
        students: String? = null,
        raids: String? = null,
        events: OptionalFile? = null,
        localization: OptionalFile? = null,
    ): SchaleDbSource = SchaleDbSource { SchaleDbFixtures.files(config, students, raids, events, localization) }

    /** An importer with another corrections file, by default one without corrections. */
    fun importerWith(corrections: String = NO_CORRECTIONS): BaseDataImporter =
        BaseDataImporter(dsl, transactionManager, importProperties.copy(corrections = corrections))

    companion object {
        const val NO_CORRECTIONS = "classpath:basedata/corrections-none.json"

        /** Gimmicks of the made-up bosses alpha and bravo. */
        const val TEST_GIMMICKS = "classpath:basedata/gimmicks-test.json"

        /** An alias file without lines. */
        const val NO_ALIASES = "classpath:basedata/student-aliases-none.json"

        /** An EX step tag file without entries: the seeds alone. */
        const val NO_EX_TAGS = "classpath:basedata/ex-tags-none.json"

        /** Face points of the made-up bosses: alpha has both pictures', bravo the Insane one's. */
        const val TEST_BOSS_ART = "classpath:basedata/boss-art-test.json"
    }
}
