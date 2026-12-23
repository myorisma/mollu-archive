package mollu.archive.coupon

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.jooq.tables.records.CouponsRecord
import mollu.archive.jooq.tables.references.COUPONS
import mollu.archive.jooq.tables.references.MEMBER_COUPON_CHECKS
import mollu.archive.schedule.MainStoryDetails
import mollu.archive.schedule.ScheduleDraftCheck
import mollu.archive.schedule.ScheduleDraftJson
import mollu.archive.schedule.ScheduleError
import mollu.archive.schedule.ScheduleException
import mollu.archive.schedule.ScheduleProblemCode
import mollu.archive.schedule.ScheduleReason
import mollu.archive.schedule.kstText
import org.jooq.DSLContext
import org.jooq.JSON
import org.jooq.impl.DSL
import tools.jackson.core.type.TypeReference
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset

/** One coupon that passed the check, with the picture it will be stored with. */
data class CheckedCoupon(
    val code: String,
    val rewards: List<CouponReward>,
    val startsAt: OffsetDateTime,
    val endsAt: OffsetDateTime,
    val pictureKey: String?,
    val pictureSourceUrl: String?,
)

data class CheckedCouponNotice(
    val sourceUrl: String,
    val noticeDate: LocalDate,
    val coupons: List<CheckedCoupon>,
)

/**
 * The coupons (spec 6.2 `coupons`, `member_coupon_checks`; spec 8 `/coupons`, `/me/coupons`,
 * `/admin/coupons`). A save replaces every coupon of the notice's address; the check rows are keyed by
 * code, and a code that leaves the table (a re-save that drops it, a delete) takes its rows along, so a
 * later notice reusing the code starts unmarked.
 */
class Coupons(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    /** The admin writes, one at a time: the code check and the replace see the same table. */
    fun lock() {
        dsl.execute("select pg_advisory_xact_lock($LOCK_KEY)")
    }

    /** A member's mark waits for an admin write, so it never lands on a code that is being deleted. */
    private fun lockShared() {
        dsl.execute("select pg_advisory_xact_lock_shared($LOCK_KEY)")
    }

    /**
     * Every refused field at once, each with its JSON Pointer. A coupon whose draft names no picture
     * keeps the picture the stored coupon of the same notice and code has (spec 6.2).
     */
    fun check(draft: CouponDraft): CheckedCouponNotice {
        val errors = mutableListOf<ScheduleError>()

        fun refuse(
            reason: ScheduleReason,
            path: String,
        ) {
            errors += ScheduleError(reason, path)
        }

        if (!isHttps(draft.sourceUrl)) refuse(ScheduleReason.INVALID_SOURCE_URL, "/sourceUrl")
        val noticeDate = ScheduleDraftCheck.parseDate(draft.noticeDate)
        if (noticeDate == null) refuse(ScheduleReason.INVALID_DATE, "/noticeDate")
        if (draft.coupons.isEmpty()) refuse(ScheduleReason.NO_ENTRIES, "/coupons")
        if (draft.coupons.size > MAX_COUPONS) refuse(ScheduleReason.INVALID_VALUE, "/coupons")

        val seen = mutableSetOf<String>()
        val checked =
            draft.coupons.mapIndexedNotNull { index, coupon ->
                val at = "/coupons/$index"
                val before = errors.size
                when {
                    !CODE.matches(coupon.code) -> refuse(ScheduleReason.INVALID_CODE, "$at/code")
                    !seen.add(coupon.code.lowercase()) -> refuse(ScheduleReason.DUPLICATE_CODE, "$at/code")
                }
                val startsAt = ScheduleDraftCheck.parseTime(coupon.startsAt)
                if (startsAt == null) refuse(ScheduleReason.INVALID_TIME, "$at/startsAt")
                val endsAt =
                    when (val text = coupon.endsAt) {
                        null -> {
                            refuse(ScheduleReason.END_REQUIRED, "$at/endsAt")
                            null
                        }

                        else -> {
                            ScheduleDraftCheck.parseTime(text).also {
                                if (it == null) refuse(ScheduleReason.INVALID_TIME, "$at/endsAt")
                            }
                        }
                    }
                if (startsAt != null && endsAt != null && !endsAt.isAfter(startsAt)) {
                    refuse(ScheduleReason.END_NOT_AFTER_START, "$at/endsAt")
                }
                if (coupon.rewards.size !in 1..MAX_REWARDS) refuse(ScheduleReason.INVALID_VALUE, "$at/rewards")
                coupon.rewards.forEachIndexed { i, reward ->
                    if (reward.amount !in 1..MAX_AMOUNT) refuse(ScheduleReason.INVALID_VALUE, "$at/rewards/$i/amount")
                    val labelOk =
                        if (reward.item == CouponRewardItem.OTHER) {
                            reward.label != null && MainStoryDetails.isText(reward.label, MAX_LABEL)
                        } else {
                            reward.label == null
                        }
                    if (!labelOk) refuse(ScheduleReason.INVALID_VALUE, "$at/rewards/$i/label")
                }
                val key = coupon.pictureKey
                val source = coupon.pictureSourceUrl
                if (key != null && !isPictureKey(key)) refuse(ScheduleReason.INVALID_PICTURE_KEY, "$at/pictureKey")
                if (source != null && !isHttps(source)) {
                    refuse(ScheduleReason.INVALID_SOURCE_URL, "$at/pictureSourceUrl")
                }
                if (key == null && source != null) refuse(ScheduleReason.INVALID_VALUE, "$at/pictureKey")
                if (key != null && source == null) refuse(ScheduleReason.INVALID_VALUE, "$at/pictureSourceUrl")
                if (errors.size > before) return@mapIndexedNotNull null
                CheckedCoupon(coupon.code, coupon.rewards, startsAt!!, endsAt!!, key, source)
            }

        val codes = checked.map { it.code }
        if (codes.isNotEmpty()) {
            dsl
                .select(COUPONS.CODE, COUPONS.SOURCE_URL)
                .from(COUPONS)
                .where(DSL.lower(COUPONS.CODE).`in`(codes.map { it.lowercase() }))
                .and(COUPONS.SOURCE_URL.ne(draft.sourceUrl))
                .fetch()
                .forEach { (code, other) ->
                    val index = draft.coupons.indexOfFirst { it.code.equals(code, ignoreCase = true) }
                    errors += ScheduleError(ScheduleReason.CODE_TAKEN, "/coupons/$index/code", other)
                }
        }
        if (errors.isNotEmpty()) throw ScheduleException(ScheduleProblemCode.COUPON_REJECTED, errors)

        val stored =
            dsl
                .select(COUPONS.CODE, COUPONS.PICTURE_KEY, COUPONS.PICTURE_SOURCE_URL)
                .from(COUPONS)
                .where(COUPONS.SOURCE_URL.eq(draft.sourceUrl))
                .and(COUPONS.PICTURE_KEY.isNotNull)
                .fetch()
                .associate { it.value1()!!.lowercase() to (it.value2()!! to it.value3()!!) }
        return CheckedCouponNotice(
            draft.sourceUrl,
            noticeDate!!,
            checked.map { coupon ->
                val kept = stored[coupon.code.lowercase()]
                if (coupon.pictureKey != null || kept == null) {
                    coupon
                } else {
                    coupon.copy(pictureKey = kept.first, pictureSourceUrl = kept.second)
                }
            },
        )
    }

    /** Replaces the coupons of [notice]'s address; how many rows went. Dropped codes lose their marks. */
    fun replace(
        notice: CheckedCouponNotice,
        now: Instant,
    ): Int {
        val removed =
            dsl
                .deleteFrom(COUPONS)
                .where(COUPONS.SOURCE_URL.eq(notice.sourceUrl))
                .returning(COUPONS.CODE)
                .fetch(COUPONS.CODE)
                .filterNotNull()
        val created = now.atOffset(ZoneOffset.UTC)
        for (coupon in notice.coupons) {
            dsl
                .insertInto(COUPONS)
                .set(COUPONS.SOURCE_URL, notice.sourceUrl)
                .set(COUPONS.NOTICE_DATE, notice.noticeDate)
                .set(COUPONS.CODE, coupon.code)
                .set(COUPONS.REWARDS, JSON.valueOf(ScheduleDraftJson.mapper.writeValueAsString(coupon.rewards)))
                .set(COUPONS.STARTS_AT, coupon.startsAt)
                .set(COUPONS.ENDS_AT, coupon.endsAt)
                .set(COUPONS.PICTURE_KEY, coupon.pictureKey)
                .set(COUPONS.PICTURE_SOURCE_URL, coupon.pictureSourceUrl)
                .set(COUPONS.CREATED_AT, created)
                .execute()
        }
        deleteChecks(removed.map { it.lowercase() } - notice.coupons.map { it.code.lowercase() }.toSet())
        return removed.size
    }

    /** Deletes the coupons of [sourceUrl] and their codes' marks; how many coupons there were. */
    fun delete(sourceUrl: String): Int {
        val codes =
            dsl
                .deleteFrom(COUPONS)
                .where(COUPONS.SOURCE_URL.eq(sourceUrl))
                .returning(COUPONS.CODE)
                .fetch(COUPONS.CODE)
                .filterNotNull()
        deleteChecks(codes.map { it.lowercase() })
        return codes.size
    }

    private fun deleteChecks(codes: Collection<String>) {
        if (codes.isEmpty()) return
        dsl.deleteFrom(MEMBER_COUPON_CHECKS).where(MEMBER_COUPON_CHECKS.CODE.`in`(codes)).execute()
    }

    /** Every stored coupon by notice: the newest notice date first, then by address; coupons by start. */
    fun notices(): List<CouponNotice> {
        val pictures = picturesServed()
        return dsl
            .selectFrom(COUPONS)
            .orderBy(COUPONS.NOTICE_DATE.desc(), COUPONS.SOURCE_URL, COUPONS.STARTS_AT, COUPONS.CODE)
            .fetch()
            .groupBy { it.sourceUrl!! }
            .values
            .map { rows ->
                CouponNotice(
                    rows.first().sourceUrl!!,
                    rows.first().noticeDate!!.toString(),
                    rows.maxOf { it.createdAt!! }.toInstant(),
                    rows.map {
                        val (key, source) = it.pictureKey to it.pictureSourceUrl
                        view(it.code!!, rewards(it), it.startsAt!!, it.endsAt!!, key, source, pictures)
                    },
                )
            }
    }

    /** [notice] as the admin screen shows it: a preview ([savedAt] null) or the saved one. */
    fun view(
        notice: CheckedCouponNotice,
        savedAt: Instant?,
    ): CouponNotice {
        val pictures = picturesServed()
        return CouponNotice(
            notice.sourceUrl,
            notice.noticeDate.toString(),
            savedAt,
            notice.coupons
                .sortedWith(compareBy({ it.startsAt }, { it.code }))
                .map {
                    view(it.code, it.rewards, it.startsAt, it.endsAt, it.pictureKey, it.pictureSourceUrl, pictures)
                },
        )
    }

    /**
     * The coupons open at [now] (start ≤ now < end), soonest end first. [memberId] adds each one's
     * `redeemed`; null (a guest) leaves it out.
     */
    fun open(
        now: Instant,
        memberId: Long?,
    ): List<CouponItem> {
        val at = now.atOffset(ZoneOffset.UTC)
        val rows =
            dsl
                .selectFrom(COUPONS)
                .where(COUPONS.STARTS_AT.le(at))
                .and(COUPONS.ENDS_AT.gt(at))
                .orderBy(COUPONS.ENDS_AT, COUPONS.CODE)
                .fetch()
        val marked =
            if (memberId == null || rows.isEmpty()) {
                emptySet()
            } else {
                dsl
                    .select(MEMBER_COUPON_CHECKS.CODE)
                    .from(MEMBER_COUPON_CHECKS)
                    .where(MEMBER_COUPON_CHECKS.USER_ID.eq(memberId))
                    .and(MEMBER_COUPON_CHECKS.CODE.`in`(rows.map { it.code!!.lowercase() }))
                    .fetchSet(MEMBER_COUPON_CHECKS.CODE)
            }
        val pictures = if (rows.any { it.pictureKey != null }) picturesServed() else false
        return rows.map {
            CouponItem(
                code = it.code!!,
                rewards = rewards(it),
                startsAt = kstText(it.startsAt!!),
                endsAt = kstText(it.endsAt!!),
                sourceUrl = it.sourceUrl!!,
                pictureUrl = if (pictures) assets.urlOf(it.pictureKey) else null,
                redeemed = memberId?.let { _ -> it.code!!.lowercase() in marked },
            )
        }
    }

    /**
     * The member's mark on [code], in any case; idempotent. Only a coupon open at [now] may be marked,
     * since the screen shows no other (AI pick); any other code is `couponNotFound`.
     */
    fun mark(
        memberId: Long,
        code: String,
        now: Instant,
    ) {
        lockShared()
        val at = now.atOffset(ZoneOffset.UTC)
        val open =
            COUPONS.STARTS_AT
                .le(at)
                .and(COUPONS.ENDS_AT.gt(at))
                .and(DSL.lower(COUPONS.CODE).eq(code.lowercase()))
        if (!dsl.fetchExists(COUPONS, open)) throw CouponNotFoundException()
        dsl
            .insertInto(MEMBER_COUPON_CHECKS)
            .set(MEMBER_COUPON_CHECKS.USER_ID, memberId)
            .set(MEMBER_COUPON_CHECKS.CODE, code.lowercase())
            .set(MEMBER_COUPON_CHECKS.CHECKED_AT, now.atOffset(ZoneOffset.UTC))
            .onConflictDoNothing()
            .execute()
    }

    /** Removes the member's mark on [code], if there is one. */
    fun unmark(
        memberId: Long,
        code: String,
    ) {
        dsl
            .deleteFrom(MEMBER_COUPON_CHECKS)
            .where(MEMBER_COUPON_CHECKS.USER_ID.eq(memberId))
            .and(MEMBER_COUPON_CHECKS.CODE.eq(code.lowercase()))
            .execute()
    }

    private fun picturesServed(): Boolean = !AssetTakedown.isTakenDown(dsl, AssetPrefixes.COUPON_PICTURE)

    private fun view(
        code: String,
        rewards: List<CouponReward>,
        startsAt: OffsetDateTime,
        endsAt: OffsetDateTime,
        pictureKey: String?,
        pictureSourceUrl: String?,
        pictures: Boolean,
    ) = CouponView(
        code,
        rewards,
        kstText(startsAt),
        kstText(endsAt),
        pictureKey,
        pictureSourceUrl,
        if (pictures) assets.urlOf(pictureKey) else null,
    )

    private fun rewards(row: CouponsRecord): List<CouponReward> =
        ScheduleDraftJson.mapper.readValue(row.rewards!!.data(), REWARDS)

    companion object {
        /**
         * The SQL key of the coupon writes' advisory lock, per schema like the import's, so parallel test
         * runs on one database never wait for each other.
         */
        const val LOCK_KEY = "hashtext('mollu.coupons:' || current_schema())"

        /**
         * `coupons.code` is a varchar(32); letters and digits only, so it is a safe path segment (AI pick).
         * Unique and matched without case (`lower(code)`, AI pick); kept as typed for the screen.
         */
        val CODE = Regex("^[A-Za-z0-9]{1,32}$")

        /** Coupons in one draft, rewards in one coupon, and a reward's amount: generous caps (AI pick). */
        const val MAX_COUPONS = 50
        const val MAX_REWARDS = 10
        const val MAX_AMOUNT = 1_000_000

        /** An `other` reward's label (design standard 89.7). */
        const val MAX_LABEL = 20

        /** `coupons.source_url` and `picture_source_url` are varchar(500). */
        private const val MAX_URL = 500

        /** `coupons.picture_key` is a varchar(200). */
        private const val MAX_PICTURE_KEY = 200

        private val REWARDS = object : TypeReference<List<CouponReward>>() {}

        fun isHttps(url: String): Boolean =
            url.length <= MAX_URL &&
                url.startsWith("https://") &&
                url.length > "https://".length &&
                url.none { it.isWhitespace() || it.isISOControl() }

        /** A WebP directly under `coupons/picture/` (the upload's keys, spec 11.1). */
        fun isPictureKey(key: String): Boolean {
            val name = key.removePrefix(AssetPrefixes.COUPON_PICTURE)
            return key.length <= MAX_PICTURE_KEY &&
                name.length < key.length &&
                '/' !in name &&
                name.endsWith(".webp") &&
                name.length > ".webp".length &&
                AssetKeys.isValidKey(key)
        }
    }
}
