package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.AssetStores
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.BossArtKind
import mollu.archive.assets.BossArtPicture
import mollu.archive.assets.ClassImageUpload
import mollu.archive.basedata.ImportResult
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.BOSS_LOBBY_BACKGROUNDS
import org.jooq.DSLContext
import org.jooq.impl.DSL
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import java.security.MessageDigest
import java.util.HexFormat

/**
 * The server half of the My tactics card's boss pictures (spec 11.1): the `fill-boss-insane` and
 * `fill-boss-lobby-bg` commands. The pictures are uploaded from a local folder first (`boss-art`,
 * [mollu.archive.assets.BossArtUpload]); this command then looks in the store and records each
 * key, with [ClassImageUpload.RECORDED_SOURCE] as its source. It sends no request to any site and
 * never writes to the store. The same rules as [BossBannerFiller], per place:
 *
 * - [BossArtKind.INSANE]: one place per boss row, written to `bosses.insane_*`;
 * - [BossArtKind.LOBBY_BG]: one place per boss row and terrain, written to a row of
 *   `boss_lobby_backgrounds` (made on the first fill).
 *
 * For every place: no `<code>-<hash>.png` is `noSource` (the place stays); more than one is
 * `ambiguousFile`; one for a picture the code does not know is `sourceNotAllowed`; one is read
 * back, and only a PNG of at most 1 MB whose bytes match the hash in its key and the full SHA-256
 * in the code is recorded, with one statement that applies only when the place is not taken down
 * and no takedown flag covers the kind's prefix. A takedown flag on the prefix fails the run before
 * the store is opened (exit code 1). The store's `STOP` too.
 */
@Service
class BossArtFiller(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** One place a picture can go: a boss, or a boss and a terrain. */
    private data class Place(
        val bossKey: String,
        val terrain: String?,
        val currentKey: String?,
        val currentSource: String?,
        val currentCopiedFrom: String?,
        val takenDown: Boolean,
    ) {
        override fun toString(): String = if (terrain == null) bossKey else "$bossKey $terrain"
    }

    fun run(
        kind: BossArtKind,
        store: AssetStore? = null,
        pictures: List<BossArtPicture> = kind.pictures,
    ): BossArtFillResult {
        val label = "${kind.label} fill"
        var filled = 0
        var unchanged = 0
        var missing = 0
        var takenDown = 0
        val failures = mutableListOf<BossArtFailure>()
        val known = pictures.filter { it.kind == kind }.associateBy { it.bossKey to it.terrain }
        val error =
            try {
                if (AssetTakedown.isTakenDown(dsl, kind.prefix)) {
                    throw FillStopped(
                        "the ${kind.value} pictures are taken down (an operation_flags ${AssetTakedown.FLAG} row " +
                            "covers ${kind.prefix})",
                    )
                }
                val opened = store ?: AssetStores.open(assets)
                if (opened.isStopped()) throw FillStopped("the asset store ($opened) holds a STOP file")
                log.info("{} started (store {})", label, opened)
                val listed = opened.list(kind.prefix)
                for (place in places(kind)) {
                    if (place.takenDown) {
                        takenDown++
                        continue
                    }
                    val fail = { reason: StudentIconFailureReason, message: String ->
                        failures += BossArtFailure(place.bossKey, place.terrain, reason, message)
                        log.warn("{}: {} failed ({}): {}", label, place, reason.code, message)
                    }
                    val matches = listed.filter { BossArtPicture.isFile(kind, place.bossKey, place.terrain, it) }
                    val sha256 = known[place.bossKey to place.terrain]?.sha256
                    when {
                        matches.isEmpty() -> {
                            missing++
                            log.debug("{}: no picture of {} in the store", label, place)
                        }

                        matches.size > 1 -> {
                            fail(StudentIconFailureReason.AMBIGUOUS_FILE, "${matches.size} objects: $matches")
                        }

                        sha256 == null -> {
                            fail(
                                StudentIconFailureReason.SOURCE_NOT_ALLOWED,
                                "${matches.single()} is not one of the known pictures",
                            )
                        }

                        else -> {
                            val key = matches.single()
                            val bytes = opened.read(key)
                            val problem =
                                when {
                                    bytes == null -> StudentIconFailureReason.FILE_MISSING
                                    else -> ImageCheck.check(bytes, BossArtKind.MAX_BYTES, ImageFormat.PNG)
                                }
                            val current =
                                place.currentKey == key &&
                                    place.currentSource == SOURCE &&
                                    place.currentCopiedFrom == SOURCE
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
                                        "$key is not the picture of $place (SHA-256 differs)",
                                    )
                                }

                                current -> {
                                    unchanged++
                                }

                                record(kind, place, key) -> {
                                    filled++
                                }

                                else -> {
                                    fail(
                                        StudentIconFailureReason.SOURCE_CHANGED,
                                        "the place was taken down during the run",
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
        val result = BossArtFillResult(filled, unchanged, missing, takenDown, failures.toList(), error)
        val counts =
            "filled ${result.filled}, unchanged ${result.unchanged}, noSource ${result.noSource}, " +
                "takenDown ${result.takenDown}, failed ${result.failed}, exit code ${result.exitCode}"
        if (result.error == null) {
            log.info("{} finished ({})", label, counts)
        } else {
            log.error("{} failed: {} ({})", label, result.error, counts)
        }
        return result
    }

    /** Every place of [kind], boss by boss (and terrain by terrain), with what it holds now. */
    private fun places(kind: BossArtKind): List<Place> {
        val bosses = dsl.selectFrom(BOSSES).orderBy(BOSSES.KEY.asc()).fetch()
        return when (kind) {
            BossArtKind.INSANE -> {
                bosses.map {
                    Place(it.key!!, null, it.insaneKey, it.insaneSourceUrl, it.insaneCopiedFrom, it.insaneTakenDown!!)
                }
            }

            BossArtKind.LOBBY_BG -> {
                val rows =
                    dsl
                        .selectFrom(BOSS_LOBBY_BACKGROUNDS)
                        .fetch()
                        .associateBy { it.bossKey!! to it.terrain!! }
                bosses.flatMap { boss ->
                    Terrain.entries.map { terrain ->
                        val row = rows[boss.key!! to terrain.code]
                        Place(
                            boss.key!!,
                            terrain.code,
                            row?.storageKey,
                            row?.sourceUrl,
                            row?.copiedFrom,
                            row?.takenDown == true,
                        )
                    }
                }
            }
        }
    }

    private fun record(
        kind: BossArtKind,
        place: Place,
        key: String,
    ): Boolean =
        when (kind) {
            BossArtKind.INSANE -> {
                dsl
                    .update(BOSSES)
                    .set(BOSSES.INSANE_KEY, key)
                    .set(BOSSES.INSANE_SOURCE_URL, SOURCE)
                    .set(BOSSES.INSANE_COPIED_FROM, SOURCE)
                    .where(BOSSES.KEY.eq(place.bossKey))
                    .and(BOSSES.INSANE_TAKEN_DOWN.isFalse)
                    .and(AssetTakedown.notTakenDown(kind.prefix))
                    .execute() == 1
            }

            BossArtKind.LOBBY_BG -> {
                val t = BOSS_LOBBY_BACKGROUNDS
                dsl
                    .insertInto(t, t.BOSS_KEY, t.TERRAIN, t.STORAGE_KEY, t.SOURCE_URL, t.COPIED_FROM)
                    .select(
                        DSL
                            .select(
                                DSL.value(place.bossKey),
                                DSL.value(place.terrain!!),
                                DSL.value(key),
                                DSL.value(SOURCE),
                                DSL.value(SOURCE),
                            ).where(AssetTakedown.notTakenDown(kind.prefix)),
                    ).onConflict(t.BOSS_KEY, t.TERRAIN)
                    .doUpdate()
                    .set(t.STORAGE_KEY, key)
                    .set(t.SOURCE_URL, SOURCE)
                    .set(t.COPIED_FROM, SOURCE)
                    .where(t.TAKEN_DOWN.isFalse)
                    .execute() == 1
            }
        }

    private fun sha256(bytes: ByteArray): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private class FillStopped(
        message: String,
    ) : RuntimeException(message)

    companion object {
        private const val SOURCE = ClassImageUpload.RECORDED_SOURCE
    }
}

data class BossArtFailure(
    val bossKey: String,
    /** The terrain of a lobby background; null for the Insane art. */
    val terrain: String?,
    val reason: StudentIconFailureReason,
    val message: String,
)

/**
 * What one boss picture fill did. [exitCode] means what the banner fill's means: 0, 2 some pictures
 * failed (their places stay as they were), 1 the run failed ([error]).
 */
data class BossArtFillResult(
    val filled: Int,
    val unchanged: Int,
    /** Places without a picture in the store (never a failure). */
    val noSource: Int,
    /** Places skipped because their picture is taken down. */
    val takenDown: Int,
    val failures: List<BossArtFailure>,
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
