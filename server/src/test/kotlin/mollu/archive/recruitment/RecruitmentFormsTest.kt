package mollu.archive.recruitment

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals

/** [RecruitmentForms] on made-up IDs: 1 and 2 are two linked 폼, 3 has one. */
class RecruitmentFormsTest {
    private val links = mapOf(1 to 2, 2 to 1)

    private fun kept(
        named: Set<Int>,
        links: Map<Int, Int> = this.links,
    ) = RecruitmentForms.of(links, named).let { form -> listOf(1, 2, 3).map(form) }

    @Test
    fun `the 폼 a banner names is kept`() {
        assertEquals(listOf(2, 2, 3), kept(named = setOf(2)))
    }

    @Test
    fun `both 폼 named or neither keeps the lower ID, and a link on one 폼 is enough`() {
        assertEquals(listOf(1, 1, 3), kept(named = setOf(1, 2)))
        assertEquals(listOf(1, 1, 3), kept(named = emptySet()))
        assertEquals(listOf(1, 1, 3), kept(named = emptySet(), links = mapOf(2 to 1)))
    }
}
