package mollu.archive.basedata.images

import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.STUDENTS
import org.jooq.DSLContext
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service

/**
 * The `fill-portrait-boxes` command (V59): measures the opaque box of every stored full-body picture
 * whose row has a `portrait_key` and no `portrait_box` yet, and records it. For the pictures copied
 * before the copy measured them; the copy writes the box itself from then on. It reads the store
 * and never writes to it, and sends no request.
 *
 * A takedown flag on `students/portrait/` (or a wider prefix) stops it before any read (exit code
 * 1). Each box is written with one update that applies only when the row still names the same key,
 * has no box, and no flag covers the prefix. A picture that is
 * missing or cannot be measured is a failure (exit code 2) and keeps no box; the next run tries again.
 */
@Service
class PortraitBoxFiller(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** [store] replaces the one the settings name (tests). */
    fun run(store: AssetStore? = null): PortraitBoxFillResult {
        val result = fill(store)
        val counts =
            "filled ${result.filled}, unchanged ${result.unchanged}, failed ${result.failed.size}, exit code ${result.exitCode}"
        if (result.error == null) {
            log.info("{} finished ({})", LABEL, counts)
        } else {
            log.error("{} failed: {} ({})", LABEL, result.error, counts)
        }
        return result
    }

    private fun fill(givenStore: AssetStore?): PortraitBoxFillResult {
        if (AssetTakedown.isTakenDown(dsl, PREFIX)) {
            return PortraitBoxFillResult(
                0,
                0,
                emptyList(),
                "the portrait pictures are taken down (an operation_flags ${AssetTakedown.FLAG} row covers $PREFIX)",
            )
        }
        val store =
            try {
                givenStore ?: AssetStores.open(assets)
            } catch (e: AssetStoreException) {
                return PortraitBoxFillResult(0, 0, emptyList(), "asset store: ${e.message}")
            }
        log.info("{} started (store {})", LABEL, store)
        val rows =
            dsl
                .select(STUDENTS.ID, STUDENTS.PORTRAIT_KEY, STUDENTS.PORTRAIT_BOX)
                .from(STUDENTS)
                .where(STUDENTS.PORTRAIT_KEY.isNotNull)
                .orderBy(STUDENTS.ID)
                .fetch()
        var filled = 0
        var unchanged = 0
        val failed = mutableListOf<Int>()
        for (row in rows) {
            val id = row.value1()!!
            val key = row.value2()!!
            if (row.value3() != null) {
                unchanged++
                continue
            }
            val box =
                try {
                    val bytes = store.read(key) ?: throw PortraitBoxException("$key is not in the store")
                    PortraitBox.measure(bytes) ?: throw PortraitBoxException("no pixel of $key is opaque enough")
                } catch (e: AssetStoreException) {
                    // The store itself fails: stop, keeping the counts of what is already written.
                    return PortraitBoxFillResult(filled, unchanged, failed, "asset store: ${e.message}")
                } catch (e: PortraitBoxException) {
                    log.warn("{}: student {} failed: {}", LABEL, id, e.message)
                    failed += id
                    continue
                }
            val updated =
                dsl
                    .update(STUDENTS)
                    .set(STUDENTS.PORTRAIT_BOX, box.toColumn())
                    .where(STUDENTS.ID.eq(id))
                    .and(STUDENTS.PORTRAIT_KEY.eq(key))
                    .and(STUDENTS.PORTRAIT_BOX.isNull)
                    .and(AssetTakedown.notTakenDown(PREFIX))
                    .execute() == 1
            if (updated) filled++ else log.info("{}: student {} changed while it was measured; left", LABEL, id)
        }
        return PortraitBoxFillResult(filled, unchanged, failed, null)
    }

    private companion object {
        const val LABEL = "Portrait box fill"
        const val PREFIX = AssetPrefixes.STUDENT_PORTRAIT
    }
}

/** What one fill did; [exitCode] 0 done, 2 some picture failed, 1 the fill did not run. */
data class PortraitBoxFillResult(
    val filled: Int,
    val unchanged: Int,
    val failed: List<Int>,
    val error: String?,
) {
    val exitCode: Int
        get() =
            when {
                error != null -> ImportResult.EXIT_FAILED
                failed.isNotEmpty() -> ImportResult.EXIT_ATTENTION
                else -> ImportResult.EXIT_OK
            }
}
