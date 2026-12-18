package mollu.archive.basedata

import mollu.archive.basedata.schaledb.SeasonKey
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.time.Instant

/** Made-up facts and corrections. The facts are those of the fixture files in `basedata/schaledb/`. */
object BaseDataSamples {
    private val mapper = JsonMapper.builder().build()

    val student =
        StudentFacts(
            id = 91001,
            name = "테스트학생01",
            role = Role.STRIKER,
            attackType = AttackType.EXPLOSION,
            defenseType = ArmorType.LIGHT,
            tacticRole = TacticRole.DEALER,
            releasedJp = true,
            releasedGlobal = true,
            imageSourceUrl = "https://schaledb.test/images/student/icon/91001.webp",
        )

    val boss =
        BossFacts(
            key = "alpha",
            name = "테스트보스알파",
            supportsTotalAssault = true,
            supportsGrandAssault = true,
            armorType = ArmorType.HEAVY,
            subArmorType = ArmorType.LIGHT,
            terrains = listOf(Terrain.STREET, Terrain.OUTDOOR),
            maxDifficultyJp = Difficulty.LUNATIC,
            maxDifficultyGlobal = Difficulty.LUNATIC,
            attackType = BossAttackType.EXPLOSION,
            attackTypeInsane = BossAttackType.PIERCE,
        )

    val season =
        SeasonFacts(
            key = SeasonKey(Region.JP, Content.GRAND_ASSAULT, 1),
            seasonDisplay = "1",
            bossKey = "alpha",
            terrain = Terrain.OUTDOOR,
            startsAt = Instant.ofEpochSecond(1605000000),
            endsAt = Instant.ofEpochSecond(1605500000),
            armorTypes =
                mapOf(
                    ArmorType.LIGHT to Difficulty.INSANE,
                    ArmorType.HEAVY to Difficulty.TORMENT,
                    ArmorType.SPECIAL to Difficulty.TORMENT,
                ),
        )

    val context = ValidationContext(bossKeys = setOf("alpha", "bravo", "charlie"))

    fun json(text: String): JsonNode = mapper.readTree(text)

    /** A correction of [facts]' row. [value] is JSON text. */
    fun correction(
        facts: BaseDataFacts,
        field: String,
        value: String,
        origin: CorrectionOrigin = CorrectionOrigin.ADMIN,
    ): Correction = Correction(facts.entity(), facts.entityKey(), field, json(value), origin)
}
