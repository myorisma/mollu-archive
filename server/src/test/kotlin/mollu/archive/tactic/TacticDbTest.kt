package mollu.archive.tactic

import mollu.archive.account.AccountDbTest
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.tactic.document.CURRENT_SCHEMA_VERSION
import mollu.archive.tactic.document.TacticDocument
import org.junit.jupiter.api.BeforeEach
import java.time.ZoneOffset

/**
 * Base of the tests that use the tactic tables (plan step 6, section 9, common). It widens
 * [AccountDbTest] and shares its context.
 *
 * The run's schema is shared by every test class, so each test starts from empty tactic, gimmick
 * and base data tables (another class may have left imported rows that would collide with ours)
 * and then writes [TacticTestData]. The account tables are emptied by the base class first.
 */
abstract class TacticDbTest : AccountDbTest() {
    lateinit var seasons: TacticTestData.Seasons

    @BeforeEach
    fun clearTactics() {
        // operation_flags too: a takedown flag left by one test must not hide another's pictures.
        dsl.execute(
            "truncate tactics, tactic_parties, tactic_party_members, gimmicks, season_armor_types, seasons, " +
                "boss_terrains, bosses, students, operation_flags restart identity cascade",
        )
        seasons = TacticTestData.insert(dsl)
    }

    /**
     * Sets a tactic's visibility and its publish time in one update, in SQL, for the tests that
     * only need a tactic to be shared: a public one gets a publish time (tactics_published_check),
     * any other none. The API's own rules are TacticVisibilityApiTest's.
     */
    fun setVisibility(
        publicId: String,
        visibility: Visibility,
    ) {
        val publishedAt = if (visibility == Visibility.PUBLIC) clock.now().atOffset(ZoneOffset.UTC) else null
        val updated =
            dsl
                .update(TACTICS)
                .set(TACTICS.VISIBILITY, visibility.code)
                .set(TACTICS.PUBLISHED_AT, publishedAt)
                .where(TACTICS.PUBLIC_ID.eq(publicId))
                .execute()
        check(updated == 1) { "No tactic $publicId" }
    }

    /** Hides a tactic in SQL, as step 14's hiding will: the revision stays. */
    fun hide(publicId: String) {
        val updated =
            dsl
                .update(TACTICS)
                .set(TACTICS.HIDDEN_AT, clock.now().atOffset(ZoneOffset.UTC))
                .set(TACTICS.HIDDEN_REASON, "테스트 숨김")
                .where(TACTICS.PUBLIC_ID.eq(publicId))
                .execute()
        check(updated == 1) { "No tactic $publicId" }
    }

    private var nextPublicId = 0

    /**
     * A new private tactic of [authorId] for the base data's boss alpha (total assault, outdoor,
     * heavy, insane), as `POST /tactics` makes it but with [document]. Not saved yet. The default
     * public ID has the API's form (22 characters of base64url), so the API finds it.
     */
    fun newTactic(
        authorId: Long,
        document: TacticDocument = TacticDocument(CURRENT_SCHEMA_VERSION, emptyList()),
        publicId: String = "test-tactic-%010d".format(nextPublicId++),
    ): Tactic {
        val now = clock.now()
        return Tactic(
            publicId = publicId,
            authorId = authorId,
            title = "",
            description = "",
            bossKey = TacticTestData.ALPHA,
            content = Content.TOTAL_ASSAULT,
            terrain = Terrain.OUTDOOR,
            armorType = ArmorType.HEAVY,
            difficulty = Difficulty.INSANE,
            visibility = Visibility.PRIVATE,
            isFork = false,
            document = document,
            documentSchemaVersion = CURRENT_SCHEMA_VERSION,
            revision = 0,
            createdAt = now,
            updatedAt = now,
        )
    }
}
