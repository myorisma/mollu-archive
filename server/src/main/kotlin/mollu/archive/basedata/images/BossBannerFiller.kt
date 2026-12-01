package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.BossBanner
import mollu.archive.assets.BossBannerUpload
import mollu.archive.assets.ClassImageUpload
import mollu.archive.basedata.ImportResult
import mollu.archive.jooq.tables.references.BOSSES
import org.jooq.DSLContext
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import java.security.MessageDigest
import java.util.HexFormat

/**
 * The server half of the boss banners (step 11e, spec 11.1): the `fill-boss-banners` command. The
 * banners are uploaded from a local folder first (`boss-banners`, [BossBannerUpload]); this command
 * then looks in the store and writes each boss's banner key, with [ClassImageUpload.RECORDED_SOURCE]
 * as its source. It sends no request to any site and never writes to the store.
 *
 * For every boss row, under `bosses/banner/`:
 * - no `{key}-<hash>.png`: `noSource`, the row stays (not uploaded yet, or no banner such as the
 *   nightmare train);
 * - more than one: `ambiguousFile`, the row stays (remove the wrong one);
 * - one, but the boss is not one of [banners]: `sourceNotAllowed`, the row stays;
 * - one: read back, and only a PNG of at most 1 MB whose bytes match the hash in its key and the
 *   banner's full SHA-256 ([BossBanner.sha256]) is recorded, with one update that applies only when
 *   the row is not taken down and no takedown flag covers `bosses/banner/`.
 *
 * A takedown flag on `bosses/banner/` fails the run before the store is opened (exit code 1). The
 * store's `STOP` too.
 */
@Service
class BossBannerFiller(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    fun run(
        store: AssetStore? = null,
        banners: List<BossBannerUpload.Banner> = BossBannerUpload.BANNERS,
    ): BossBannerFillResult {
        var filled = 0
        var unchanged = 0
        var missing = 0
        var takenDown = 0
        val failures = mutableListOf<BossBannerFailure>()
        val known = banners.associate { it.bossKey to it.sha256 }
        val error =
            try {
                if (AssetTakedown.isTakenDown(dsl, PREFIX)) {
                    throw FillStopped(
                        "the boss banners are taken down (an operation_flags ${AssetTakedown.FLAG} row covers $PREFIX)",
                    )
                }
                val opened = store ?: AssetStores.open(assets)
                if (opened.isStopped()) throw FillStopped("the asset store ($opened) holds a STOP file")
                log.info("{} started (store {})", LABEL, opened)
                val listed = opened.list(PREFIX)
                for (row in dsl.selectFrom(BOSSES).orderBy(BOSSES.KEY.asc()).fetch()) {
                    val bossKey = row.key!!
                    if (row.bannerTakenDown!!) {
                        takenDown++
                        continue
                    }
                    val fail = { reason: StudentIconFailureReason, message: String ->
                        failures += BossBannerFailure(bossKey, reason, message)
                        log.warn("{}: {} failed ({}): {}", LABEL, bossKey, reason.code, message)
                    }
                    val matches = listed.filter { AssetKeys.isBossBannerFile(bossKey, it) }
                    val sha256 = known[bossKey]
                    when {
                        matches.isEmpty() -> {
                            missing++
                            log.info("{}: no {}{}-<hash>.png in the store", LABEL, PREFIX, bossKey)
                        }

                        matches.size > 1 -> {
                            fail(StudentIconFailureReason.AMBIGUOUS_FILE, "${matches.size} objects: $matches")
                        }

                        sha256 == null -> {
                            fail(
                                StudentIconFailureReason.SOURCE_NOT_ALLOWED,
                                "${matches.single()} is not one of the known banners",
                            )
                        }

                        else -> {
                            val key = matches.single()
                            val bytes = opened.read(key)
                            val problem =
                                when {
                                    bytes == null -> StudentIconFailureReason.FILE_MISSING
                                    else -> ImageCheck.check(bytes, BossBanner.MAX_BYTES, ImageFormat.PNG)
                                }
                            val current =
                                row.bannerKey == key && row.bannerSourceUrl == SOURCE && row.bannerCopiedFrom == SOURCE
                            when {
                                problem != null -> {
                                    fail(problem, "$key failed the ${problem.code} check")
                                }

                                !AssetKeys.matchesContent(key, bytes!!) -> {
                                    fail(
                                        StudentIconFailureReason.CONTENT_MISMATCH,
                                        "$key does not hold the bytes its name says",
                                    )
                                }

                                sha256(bytes) != sha256 -> {
                                    fail(
                                        StudentIconFailureReason.CONTENT_MISMATCH,
                                        "$key is not the banner of $bossKey (SHA-256 differs)",
                                    )
                                }

                                current -> {
                                    unchanged++
                                }

                                record(bossKey, key) -> {
                                    filled++
                                }

                                else -> {
                                    fail(
                                        StudentIconFailureReason.SOURCE_CHANGED,
                                        "the row was taken down during the run",
                                    )
                                }
                            }
                        }
                    }
                }
                null
            } catch (e: FillStopped) {
                e.message.orEmpty()
            } catch (e: AssetStoreException) {
                "asset store: ${e.message}"
            }
        val result = BossBannerFillResult(filled, unchanged, missing, takenDown, failures.toList(), error)
        val counts =
            "filled ${result.filled}, unchanged ${result.unchanged}, noSource ${result.noSource}, " +
                "takenDown ${result.takenDown}, failed ${result.failed}, exit code ${result.exitCode}"
        if (result.error == null) {
            log.info("{} finished ({})", LABEL, counts)
        } else {
            log.error("{} failed: {} ({})", LABEL, result.error, counts)
        }
        return result
    }

    private fun record(
        bossKey: String,
        key: String,
    ): Boolean =
        dsl
            .update(BOSSES)
            .set(BOSSES.BANNER_KEY, key)
            .set(BOSSES.BANNER_SOURCE_URL, SOURCE)
            .set(BOSSES.BANNER_COPIED_FROM, SOURCE)
            .where(BOSSES.KEY.eq(bossKey))
            .and(BOSSES.BANNER_TAKEN_DOWN.isFalse)
            .and(AssetTakedown.notTakenDown(PREFIX))
            .execute() == 1

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private class FillStopped(
        message: String,
    ) : RuntimeException(message)

    companion object {
        const val LABEL = "Boss banner fill"
        private const val PREFIX = AssetPrefixes.BOSS_BANNER
        private const val SOURCE = ClassImageUpload.RECORDED_SOURCE
    }
}

data class BossBannerFailure(
    val bossKey: String,
    val reason: StudentIconFailureReason,
    val message: String,
)

/**
 * What one boss banner fill did. [exitCode] means what the student icon copy's means: 0, 2 some
 * banners failed (their rows stay as they were), 1 the run failed ([error]).
 */
data class BossBannerFillResult(
    val filled: Int,
    val unchanged: Int,
    /** Bosses without a banner in the store (never a failure). */
    val noSource: Int,
    /** Bosses skipped because their banner is taken down. */
    val takenDown: Int,
    val failures: List<BossBannerFailure>,
    val error: String?,
) {
    val failed: Int get() = failures.size

    val exitCode: Int
        get() =
            when {
                error != null -> ImportResult.EXIT_FAILED
                failures.isNotEmpty() -> ImportResult.EXIT_ATTENTION
                else -> ImportResult.EXIT_OK
            }
}
