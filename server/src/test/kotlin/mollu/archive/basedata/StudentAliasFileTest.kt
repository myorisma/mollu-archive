package mollu.archive.basedata

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import kotlin.test.assertContains
import kotlin.test.assertEquals

/** Reading the student alias file (spec section 10, step 11f). */
class StudentAliasFileTest {
    private fun parse(text: String) = StudentAliasFile.parse(text.toByteArray(), "test file")

    private fun fails(
        text: String,
        message: String,
    ) {
        val error = assertThrows<StudentAliasFileException> { parse(text) }
        assertContains(error.message.orEmpty(), message)
    }

    private fun file(
        prefixes: String = "",
        aliases: String = "",
    ) = """{"costumePrefixes": [$prefixes], "aliases": [$aliases]}"""

    @Test
    fun `the real file holds the three prefix lines and the five students' ten lines`() {
        val content = StudentAliasFile.read(StudentAliasFile.DEFAULT_LOCATION)

        assertEquals(
            listOf(
                CostumePrefix("무장", listOf("무", "임")),
                CostumePrefix("새해", listOf("새", "뉴", "정")),
                CostumePrefix("체육복", listOf("체", "운")),
            ),
            content.costumePrefixes,
        )
        assertEquals(
            listOf(
                FileAlias(10145, "수키키", true),
                FileAlias(10145, "수사키", false),
                FileAlias(20049, "수미사키", true),
                FileAlias(20049, "수사키", false),
                FileAlias(10101, "수사오리", true),
                FileAlias(10101, "수오리", false),
                FileAlias(20061, "수카스미", true),
                FileAlias(20061, "수스미", false),
                FileAlias(20060, "수이부키", true),
                FileAlias(20060, "수부키", false),
            ),
            content.aliases,
        )
    }

    @Test
    fun `a line is read, enabled is true when left out`() {
        val content =
            parse(
                file(
                    """{"costume": "캠핑", "prefixes": ["캠"]}""",
                    """{"studentId": 1, "alias": " 가나 "}, {"studentId": 1, "alias": "다라", "enabled": false}""",
                ),
            )

        assertEquals(listOf(CostumePrefix("캠핑", listOf("캠"))), content.costumePrefixes)
        assertEquals(listOf(FileAlias(1, "가나", true), FileAlias(1, "다라", false)), content.aliases)
    }

    @Test
    fun `a file that is not an alias file fails as a whole`() {
        fails("[]", "the top level is not a JSON object")
        fails("{", "not valid JSON")
        fails("""{"aliases": []}""", "costumePrefixes is missing")
        fails("""{"costumePrefixes": []}""", "aliases is missing")
        fails("""{"costumePrefixes": [], "aliases": [], "other": 1}""", "unknown property \"other\"")
    }

    @Test
    fun `an unknown property, a missing one or a wrong type fails the file`() {
        fails(file(aliases = """{"studentId": 1}"""), "alias is missing")
        fails(file(aliases = """{"studentId": "1", "alias": "가"}"""), "studentId is missing or not a whole number")
        fails(file(aliases = """{"studentId": 1, "alias": "가", "enabled": "no"}"""), "enabled is not true or false")
        fails(file(aliases = """{"studentId": 1, "alias": "가", "note": ""}"""), "unknown property \"note\"")
        fails(file(aliases = """{"studentId": 1, "alias": " ( ) "}"""), "alias is empty")
        fails(file(aliases = """{"studentId": 1, "alias": "${"가".repeat(101)}"}"""), "longer than 100")
        fails(file("""{"costume": "캠핑", "prefixes": []}"""), "prefixes is empty")
        fails(file("""{"costume": "캠핑", "prefixes": [""]}"""), "prefixes[0] is not text or is empty")
        fails(file("""{"costume": "캠핑"}"""), "prefixes is missing")
    }

    @Test
    fun `a costume twice, or one alias twice for a student, fails the file`() {
        fails(
            file("""{"costume": "캠핑", "prefixes": ["캠"]}, {"costume": "캠핑", "prefixes": ["캐"]}"""),
            "repeats the costume \"캠핑\"",
        )
        // Compared as the search compares: spaces do not count.
        fails(
            file(aliases = """{"studentId": 1, "alias": "가나"}, {"studentId": 1, "alias": "가 나", "enabled": false}"""),
            "repeats the alias \"가 나\" of student 1",
        )
        // The same alias for two students is the import's business (a collision), not the file's.
        assertEquals(
            2,
            parse(file(aliases = """{"studentId": 1, "alias": "가나"}, {"studentId": 2, "alias": "가나"}""")).aliases.size,
        )
    }
}
