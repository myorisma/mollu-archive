package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetStore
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

/**
 * The server half of the boss banners (step 11e, spec 11.1): the `fill-boss-banners` command. The
 * banners are uploaded from a local folder first (`boss-banners`, [BossBannerUpload]); this command
 * then looks in the store and writes each boss's banner key, with [ClassImageUpload.RECORDED_SOURCE]
 * as its source. It sends no request to any site and never writes to the store.
 *
 * For every boss row, under `bosses/banner/`:
 * - no `{key}-<hash>.webp` (the old `.png` is not looked at): `noSource`, the row stays (not
 *   uploaded yet, or no banner such as a new boss);
 * - more than one: `ambiguousFile`, the row stays (remove the wrong one);
 * - one, but the boss is not one of [banners]: `sourceNotAllowed`, the row stays;
 * - one: read back, and only a WebP of at most 1 MB whose bytes match the hash in its key and the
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
        val known = banners.associate { it.bossKey to it.sha256 }
        val run =
            fillPictures(
                dsl,
                log,
                LABEL,
                PREFIX,
                BossBanner.MAX_BYTES,
                "the boss banners are taken down (an operation_flags ${AssetTakedown.FLAG} row covers $PREFIX)",
                "banner",
                "row",
                { store ?: AssetStores.open(assets) },
                { listed ->
                    dsl.selectFrom(BOSSES).orderBy(BOSSES.KEY.asc()).fetch().map { row ->
                        val bossKey = row.key!!
                        FillPlace(
                            bossKey,
                            listed.filter { AssetKeys.isBossBannerFile(bossKey, it) },
                            known[bossKey],
                            row.bannerKey,
                            row.bannerSourceUrl,
                            row.bannerCopiedFrom,
                            row.bannerTakenDown!!,
                            { key -> record(bossKey, key) },
                            { reason, message -> BossBannerFailure(bossKey, reason, message) },
                            ImageFormat.WEBP,
                        )
                    }
                },
                { log.info("{}: no {}{}-<hash>.webp in the store", LABEL, PREFIX, it.name) },
            )
        run.log(LABEL, log)
        return BossBannerFillResult(run.filled, run.unchanged, run.noSource, run.takenDown, run.failures, run.error)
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
