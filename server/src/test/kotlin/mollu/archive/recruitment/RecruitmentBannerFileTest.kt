package mollu.archive.recruitment

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.core.io.DefaultResourceLoader

/** The shipped banner file (recruitment record plan 9 step 4): reviewed, checked row by row, loadable. */
class RecruitmentBannerFileTest {
    private val file =
        RecruitmentBannerImport.parse(
            DefaultResourceLoader().getResource(RecruitmentBannerImport.LOCATION).inputStream.use { it.readBytes() },
        )

    @Test
    fun `the shipped file is reviewed and every row is checked against its notice`() {
        assertThat(file.reviewed).isTrue()
        assertThat(file.banners).allSatisfy { assertThat(it.check).isNull() }
    }

    @Test
    fun `the event link is left empty, not inferred from dates`() {
        assertThat(file.banners).allSatisfy { assertThat(it.event).isNull() }
    }

    @Test
    fun `every row ends after it starts and names at least one student`() {
        assertThat(file.banners).allSatisfy {
            assertThat(it.end).isAfter(it.start)
            assertThat(it.students).isNotEmpty()
        }
    }
}
