package mollu.archive.basedata

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import tools.jackson.databind.json.JsonMapper
import kotlin.test.assertContains
import kotlin.test.assertEquals

/** Test 1 of plan step 10, section 7: reading the boss gimmick file. */
class GimmickFileTest {
    private fun parse(text: String) = GimmickFile.parse(text.toByteArray(), "test file")

    private fun fails(
        text: String,
        message: String,
    ) {
        val error = assertThrows<GimmickFileException> { parse(text) }
        assertContains(error.message.orEmpty(), message)
    }

    private fun file(vararg entries: String) = """{"gimmicks": [${entries.joinToString()}]}"""

    /** A good entry with some properties replaced by raw JSON, or left out (null). */
    private fun entry(vararg changes: Pair<String, String?>): String {
        val properties =
            linkedMapOf<String, String?>(
                "id" to "101",
                "boss" to "\"alpha\"",
                "name" to "\"기믹\"",
                "category" to "\"stack\"",
                "playerAction" to "true",
                "arrowBefore" to "false",
                "displayOrder" to "1",
                "active" to "true",
            )
        changes.forEach { (name, value) -> properties[name] = value }
        return properties.entries
            .filter { it.value != null }
            .joinToString(prefix = "{", postfix = "}") { "\"${it.key}\": ${it.value}" }
    }

    @Test
    fun `the real gimmick file holds Binah's two and Drumbarka's six, with fixed IDs`() {
        assertEquals(
            listOf(
                binah(101, "모래바람", 1),
                binah(102, "레이저", 2),
                drumbarka(103, "크레인", GimmickCategory.FIELD_OBJECT, 1, playerAction = true),
                drumbarka(104, "강철 집게", GimmickCategory.FIELD_OBJECT, 2),
                drumbarka(105, "왼쪽 컨트롤러", GimmickCategory.FIELD_OBJECT, 3),
                drumbarka(106, "오른쪽 컨트롤러", GimmickCategory.FIELD_OBJECT, 4),
                drumbarka(107, "방어 자세", GimmickCategory.PERIODIC_PATTERN, 5),
                drumbarka(108, "2페이즈", GimmickCategory.HP_PHASE, 6),
            ),
            GimmickFile.read(GimmickFile.DEFAULT_LOCATION),
        )
    }

    @Test
    fun `the real gimmick file says that the names are ours and IDs are never reused`() {
        val bytes =
            checkNotNull(javaClass.classLoader.getResourceAsStream("base-data/gimmicks.json")).use { it.readBytes() }
        val comment =
            JsonMapper
                .builder()
                .build()
                .readTree(bytes)
                .get("_comment")
                .stringValue()
        assertContains(comment, "never copied from the game")
        assertContains(comment, "never reuse one")
    }

    @Test
    fun `an entry is read, and only the category may be left out`() {
        val expected = FileGimmick(101, "alpha", "기믹", GimmickCategory.STACK, true, false, 1, true)
        assertEquals(listOf(expected), parse(file(entry())))
        assertEquals(listOf(expected.copy(category = null)), parse(file(entry("category" to null))))
        assertEquals(listOf(expected.copy(category = null)), parse(file(entry("category" to "null"))))
        assertEquals(emptyList(), parse("""{"_comment": "x", "gimmicks": []}"""))
    }

    @Test
    fun `a file that is not a gimmick file fails as a whole`() {
        fails("""{"gimmicks": [""", "not valid JSON")
        fails("""{"gimmicks": []} {}""", "not valid JSON")
        fails("""[]""", "the top level is not a JSON object")
        fails("""{}""", "gimmicks is missing or not a list")
        fails("""{"gimmicks": {}}""", "gimmicks is missing or not a list")
        fails("""{"gimmicks": [], "extra": 1}""", "unknown property \"extra\"")
        fails("""{"_comment": 1, "gimmicks": []}""", "_comment is not text")
        fails(file("42"), "gimmicks[0]: not a JSON object")
        fails(file("""{"id": 101, "id": 102}"""), "not valid JSON")
        val error = assertThrows<GimmickFileException> { GimmickFile.read("classpath:basedata/nothing.json") }
        assertContains(error.message.orEmpty(), "cannot be read")
    }

    @Test
    fun `an unknown property, a missing one or a wrong type fails the file`() {
        fails(file(entry("note" to "\"x\"")), "unknown property \"note\"")
        for (name in listOf("id", "boss", "name", "playerAction", "arrowBefore", "displayOrder", "active")) {
            fails(file(entry(name to null)), "$name is missing")
            fails(file(entry(name to "null")), "$name is missing")
        }
        fails(file(entry("id" to "\"101\"")), "id is missing or not a whole number")
        fails(file(entry("id" to "101.5")), "id is missing or not a whole number")
        fails(file(entry("displayOrder" to "3000000000")), "displayOrder is missing or not a whole number")
        fails(file(entry("playerAction" to "\"true\"")), "playerAction is missing or not true or false")
        fails(file(entry("active" to "1")), "active is missing or not true or false")
        fails(file(entry("boss" to "5")), "boss is missing or not text")
        fails(file(entry("boss" to "\"\"")), "boss is empty")
        fails(file(entry("boss" to "\"${"b".repeat(33)}\"")), "boss is longer than 32 characters")
        fails(file(entry("name" to "\"  \"")), "name is empty")
        fails(file(entry("name" to "\"${"가".repeat(101)}\"")), "name is longer than 100 characters")
        assertEquals("가".repeat(100), parse(file(entry("name" to "\"${"가".repeat(100)}\""))).single().name)
        fails(file(entry("category" to "\"boss_part\"")), "unknown category")
        fails(file(entry("category" to "3")), "unknown category")
    }

    @Test
    fun `IDs stay in the file's range`() {
        // Below 101 are the common blocks, from 10000 on what the sequence gives out.
        fails(file(entry("id" to "100")), "id 100 is outside 101..9999")
        fails(file(entry("id" to "10000")), "id 10000 is outside 101..9999")
        assertEquals(
            listOf(101L, 9999L),
            parse(file(entry(), entry("id" to "9999", "name" to "\"다른 기믹\""))).map { it.id },
        )
    }

    @Test
    fun `an ID twice, or one name twice for a boss, fails the file`() {
        fails(file(entry(), entry("name" to "\"다른 기믹\"")), "gimmicks[1] repeats id 101")
        fails(file(entry(), entry("id" to "102")), "repeats the name \"기믹\" of boss alpha")
        // Two bosses may share a name.
        assertEquals(2, parse(file(entry(), entry("id" to "102", "boss" to "\"bravo\""))).size)
    }

    private fun binah(
        id: Long,
        name: String,
        order: Int,
    ) = FileGimmick(id, "binah", name, GimmickCategory.PERIODIC_PATTERN, false, false, order, true)

    /** The crane is the one the player does, and the one with the arrow. */
    private fun drumbarka(
        id: Long,
        name: String,
        category: GimmickCategory,
        order: Int,
        playerAction: Boolean = false,
    ) = FileGimmick(id, "drumbarka", name, category, playerAction, playerAction, order, true)
}
