package mollu.archive.basedata

import tools.jackson.databind.json.JsonMapper
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class BaseDataCodesTest {
    private val codeEnums: List<List<BaseDataCode>> =
        listOf(
            Role.entries,
            AttackType.entries,
            ArmorType.entries,
            TacticRole.entries,
            Terrain.entries,
            Region.entries,
            Content.entries,
            Difficulty.entries,
            RecruitKind.entries,
            Position.entries,
        )

    @Test
    fun `codes are lowercase and unique within each enum`() {
        for (entries in codeEnums) {
            val codes = entries.map { it.code }
            assertTrue(codes.all { it.matches(Regex("[a-z_]+")) }, codes.toString())
            assertEquals(codes.size, codes.toSet().size, codes.toString())
        }
    }

    @Test
    fun `codes round-trip through fromCode`() {
        assertEquals(ArmorType.SPECIAL, ArmorType.fromCode("special"))
        assertEquals(Difficulty.VERY_HARD, Difficulty.fromCode("very_hard"))
        assertEquals(null, Region.fromCode("JP"))
        assertEquals(Content.GRAND_ASSAULT, Content.fromCode("grand_assault"))
    }

    @Test
    fun `difficulty follows the SchaleDB index`() {
        assertEquals(Difficulty.NORMAL, Difficulty.fromSchaleDb(0))
        assertEquals(Difficulty.LUNATIC, Difficulty.fromSchaleDb(7))
        assertEquals(null, Difficulty.fromSchaleDb(8))
        assertEquals(null, Difficulty.fromSchaleDb(-1))
    }

    @Test
    fun `JSON carries the code`() {
        val mapper = JsonMapper.builder().build()
        assertEquals("\"very_hard\"", mapper.writeValueAsString(Difficulty.VERY_HARD))
        assertEquals(ArmorType.COMPOSITE, mapper.readValue("\"composite\"", ArmorType::class.java))
    }
}
