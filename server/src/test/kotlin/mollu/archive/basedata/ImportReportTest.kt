package mollu.archive.basedata

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals

/** Counts, capped detail lists and exit codes of one run (plan step 3, section 5). */
class ImportReportTest {
    @Test
    fun `detail lists keep at most 200 entries and say how many were left out`() {
        val report = ImportReport()
        repeat(250) { report.failed(BaseDataEntity.STUDENT, "$it", ImportFailureReason.INVALID_ITEM, "bad") }
        report.added(BaseDataEntity.BOSS, "alpha")

        val details = report.details()

        assertEquals(ImportReport.MAX_LIST, details.failures.size)
        assertEquals(mapOf("failures" to 50), details.omitted)
        assertEquals(250, report.allFailures.size)
        assertEquals(ImportCounts(added = 1, failed = 250), report.totals())
        assertEquals(listOf("student", "boss"), details.entities.keys.toList())
    }

    @Test
    fun `exit code 0 when clean, 2 with failed items or warnings, 1 when the run failed`() {
        val clean = ImportReport().apply { start(BaseDataEntity.STUDENT) }
        val withWarning =
            ImportReport().apply {
                warn(ImportWarningType.ORPHAN_CORRECTION, BaseDataEntity.STUDENT, "99999", "no such student")
            }
        val withFailure =
            ImportReport().apply { failed(BaseDataEntity.SEASON, null, ImportFailureReason.INVALID_ITEM, "bad") }

        assertEquals(0, succeeded(clean).exitCode)
        assertEquals(2, succeeded(withWarning).exitCode)
        assertEquals(2, succeeded(withFailure).exitCode)
        assertEquals(1, ImportResult(1, ImportStatus.FAILED, null, ImportCounts(), null, "offline").exitCode)
    }

    private fun succeeded(report: ImportReport) =
        ImportResult(1, ImportStatus.SUCCEEDED, "1", report.totals(), report.details(), null)
}
