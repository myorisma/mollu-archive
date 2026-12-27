package mollu.archive.recruitment

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.springframework.core.io.DefaultResourceLoader
import java.time.Duration

/** The shipped banner file (recruitment record plan 9 step 4): reviewed, no check notes left, loadable. */
class RecruitmentBannerFileTest {
    private val file =
        RecruitmentBannerImport.parse(
            DefaultResourceLoader().getResource(RecruitmentBannerImport.LOCATION).inputStream.use { it.readBytes() },
        )

    @Test
    fun `the shipped file is reviewed and carries no check notes`() {
        assertThat(file.reviewed).isTrue()
        assertThat(file.banners).allSatisfy { assertThat(it.check).isNull() }
    }

    @Test
    fun `an event is set only on a row read against its notice`() {
        assertThat(file.banners.filter { it.event != null }).allSatisfy { assertThat(it.eventChecked).isTrue() }
    }

    @Test
    fun `every row is read against its notice`() {
        // Skipped until the data PR (plan 4.3a) marks its first row; from then on no row may be left unread.
        assumeTrue(file.banners.any { it.eventChecked })
        assertThat(file.banners.filterNot { it.eventChecked }.map { it.source to it.students }).isEmpty()
    }

    @Test
    fun `the banners of one event run start within four weeks of each other`() {
        // A Korean run is about two weeks (the longest, 854 with no end in SchaleDB, held four weeks of
        // banners), so banners of one run months apart mean a row names the wrong run.
        val spread =
            file.banners
                .filter { it.event != null }
                .groupBy { it.event!! }
                .mapValues { (_, rows) ->
                    Duration.between(rows.minOf { it.start }, rows.maxOf { it.start }).toDays()
                }
        assertThat(spread.filterValues { it > 28 }).isEmpty()
    }

    @Test
    fun `every row ends after it starts and names at least one student`() {
        assertThat(file.banners).allSatisfy {
            assertThat(it.end).isAfter(it.start)
            assertThat(it.students).isNotEmpty()
        }
    }
}
