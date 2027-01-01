package mollu.archive.coupon

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.jooq.tables.references.COUPONS
import mollu.archive.jooq.tables.references.LOGIN_GIFTS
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

/** The gift that passed the check, with the picture it will be stored with. */
data class CheckedGift(
    val title: String,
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
    val gift: CheckedGift?,
)

/**
 * The coupons and gifts (spec 6.2 `coupons`, `member_coupon_checks`, `login_gifts`; spec 8 `/coupons`,
 * `/login-gifts`, `/me/coupons`, `/admin/coupons`). A save replaces every coupon and the gift of the
 * notice's address; the check rows are keyed by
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

        // The period, the rewards and the picture of a coupon or the gift at [at].
        fun period(
            starts: String,
            ends: String?,
            at: String,
        ): Pair<OffsetDateTime, OffsetDateTime>? {
            val startsAt = ScheduleDraftCheck.parseTime(starts)
            if (startsAt == null) refuse(ScheduleReason.INVALID_TIME, "$at/startsAt")
            val endsAt =
                when (ends) {
                    null -> {
                        refuse(ScheduleReason.END_REQUIRED, "$at/endsAt")
                        null
                    }

                    else -> {
                        ScheduleDraftCheck.parseTime(ends).also {
                            if (it == null) refuse(ScheduleReason.INVALID_TIME, "$at/endsAt")
                        }
                    }
                }
            if (startsAt != null && endsAt != null && !endsAt.isAfter(startsAt)) {
                refuse(ScheduleReason.END_NOT_AFTER_START, "$at/endsAt")
            }
            return if (startsAt != null && endsAt != null) startsAt to endsAt else null
        }

        fun rewards(
            rewards: List<CouponReward>,
            at: String,
        ) {
            if (rewards.size !in 1..MAX_REWARDS) refuse(ScheduleReason.INVALID_VALUE, "$at/rewards")
            rewards.forEachIndexed { i, reward ->
                if (reward.amount !in 1..MAX_AMOUNT) refuse(ScheduleReason.INVALID_VALUE, "$at/rewards/$i/amount")
                val labelOk =
                    if (reward.item == CouponRewardItem.OTHER) {
                        reward.label != null && MainStoryDetails.isText(reward.label, MAX_LABEL)
                    } else {
                        reward.label == null
                    }
                if (!labelOk) refuse(ScheduleReason.INVALID_VALUE, "$at/rewards/$i/label")
            }
        }

        fun picture(
            key: String?,
            source: String?,
            at: String,
        ) {
            if (key != null && !isPictureKey(key)) refuse(ScheduleReason.INVALID_PICTURE_KEY, "$at/pictureKey")
            if (source != null && !isHttps(source)) {
                refuse(ScheduleReason.INVALID_SOURCE_URL, "$at/pictureSourceUrl")
            }
            if (key == null && source != null) refuse(ScheduleReason.INVALID_VALUE, "$at/pictureKey")
            if (key != null && source == null) refuse(ScheduleReason.INVALID_VALUE, "$at/pictureSourceUrl")
        }

        if (!isHttps(draft.sourceUrl)) refuse(ScheduleReason.INVALID_SOURCE_URL, "/sourceUrl")
        val noticeDate = ScheduleDraftCheck.parseDate(draft.noticeDate)
        if (noticeDate == null) refuse(ScheduleReason.INVALID_DATE, "/noticeDate")
        if (draft.coupons.isEmpty() && draft.gift == null) refuse(ScheduleReason.NO_ENTRIES, "/coupons")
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
                val times = period(coupon.startsAt, coupon.endsAt, at)
                rewards(coupon.rewards, at)
                picture(coupon.pictureKey, coupon.pictureSourceUrl, at)
                if (errors.size > before) return@mapIndexedNotNull null
                val (startsAt, endsAt) = times!!
                CheckedCoupon(coupon.code, coupon.rewards, startsAt, endsAt, coupon.pictureKey, coupon.pictureSourceUrl)
            }
        val gift =
            draft.gift?.let { gift ->
                val before = errors.size
                if (!MainStoryDetails.isText(gift.title, MAX_TITLE)) refuse(ScheduleReason.INVALID_VALUE, "/gift/title")
                val times = period(gift.startsAt, gift.endsAt, "/gift")
                rewards(gift.rewards, "/gift")
                picture(gift.pictureKey, gift.pictureSourceUrl, "/gift")
                if (errors.size > before) return@let null
                val (startsAt, endsAt) = times!!
                CheckedGift(gift.title, gift.rewards, startsAt, endsAt, gift.pictureKey, gift.pictureSourceUrl)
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
        // A gift without a picture keeps the stored gift's, as a coupon does (spec 6.2).
        val storedGift =
            if (gift == null || gift.pictureKey != null) {
                null
            } else {
                dsl
                    .select(LOGIN_GIFTS.PICTURE_KEY, LOGIN_GIFTS.PICTURE_SOURCE_URL)
                    .from(LOGIN_GIFTS)
                    .where(LOGIN_GIFTS.SOURCE_URL.eq(draft.sourceUrl))
                    .and(LOGIN_GIFTS.PICTURE_KEY.isNotNull)
                    .fetchOne()
            }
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
            storedGift?.let { gift!!.copy(pictureKey = it.value1(), pictureSourceUrl = it.value2()) } ?: gift,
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
        // The gift of the address goes with the save; a draft without one leaves none (spec 8).
        dsl.deleteFrom(LOGIN_GIFTS).where(LOGIN_GIFTS.SOURCE_URL.eq(notice.sourceUrl)).execute()
        notice.gift?.let { gift ->
            dsl
                .insertInto(LOGIN_GIFTS)
                .set(LOGIN_GIFTS.SOURCE_URL, notice.sourceUrl)
                .set(LOGIN_GIFTS.NOTICE_DATE, notice.noticeDate)
                .set(LOGIN_GIFTS.TITLE, gift.title)
                .set(LOGIN_GIFTS.REWARDS, JSON.valueOf(ScheduleDraftJson.mapper.writeValueAsString(gift.rewards)))
                .set(LOGIN_GIFTS.STARTS_AT, gift.startsAt)
                .set(LOGIN_GIFTS.ENDS_AT, gift.endsAt)
                .set(LOGIN_GIFTS.PICTURE_KEY, gift.pictureKey)
                .set(LOGIN_GIFTS.PICTURE_SOURCE_URL, gift.pictureSourceUrl)
                .set(LOGIN_GIFTS.CREATED_AT, created)
                .execute()
        }
        return removed.size
    }

    /**
     * Deletes the coupons and the gift of [sourceUrl], and the coupons' marks; how many coupons and
     * gifts there were.
     */
    fun delete(sourceUrl: String): Int {
        val codes =
            dsl
                .deleteFrom(COUPONS)
                .where(COUPONS.SOURCE_URL.eq(sourceUrl))
                .returning(COUPONS.CODE)
                .fetch(COUPONS.CODE)
                .filterNotNull()
        deleteChecks(codes.map { it.lowercase() })
        return codes.size + dsl.deleteFrom(LOGIN_GIFTS).where(LOGIN_GIFTS.SOURCE_URL.eq(sourceUrl)).execute()
    }

    private fun deleteChecks(codes: Collection<String>) {
        if (codes.isEmpty()) return
        dsl.deleteFrom(MEMBER_COUPON_CHECKS).where(MEMBER_COUPON_CHECKS.CODE.`in`(codes)).execute()
    }

    /**
     * Every stored coupon and gift by notice: the newest notice date first, then by address; coupons
     * by start.
     */
    fun notices(): List<CouponNotice> {
        val pictures = picturesServed()
        val coupons =
            dsl
                .selectFrom(COUPONS)
                .orderBy(COUPONS.STARTS_AT, COUPONS.CODE)
                .fetch()
                .groupBy { it.sourceUrl!! }
        val gifts = dsl.selectFrom(LOGIN_GIFTS).fetch().associateBy { it.sourceUrl!! }
        return (coupons.keys + gifts.keys)
            .map { url ->
                val rows = coupons[url].orEmpty()
                val gift = gifts[url]
                CouponNotice(
                    url,
                    (rows.firstOrNull()?.noticeDate ?: gift!!.noticeDate!!).toString(),
                    (rows.map { it.createdAt!! } + listOfNotNull(gift?.createdAt)).max().toInstant(),
                    rows.map {
                        val (key, source) = it.pictureKey to it.pictureSourceUrl
                        view(it.code!!, rewards(it.rewards!!), it.startsAt!!, it.endsAt!!, key, source, pictures)
                    },
                    gift?.let {
                        giftView(
                            CheckedGift(
                                it.title!!,
                                rewards(it.rewards!!),
                                it.startsAt!!,
                                it.endsAt!!,
                                it.pictureKey,
                                it.pictureSourceUrl,
                            ),
                            pictures,
                        )
                    },
                )
            }.sortedWith(compareByDescending<CouponNotice> { it.noticeDate }.thenBy { it.sourceUrl })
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
            notice.gift?.let { giftView(it, pictures) },
        )
    }

    /** The gifts open at [now] (start ≤ now < end), soonest end first, then by notice address. */
    fun openGifts(now: Instant): List<LoginGiftItem> {
        val at = now.atOffset(ZoneOffset.UTC)
        val rows =
            dsl
                .selectFrom(LOGIN_GIFTS)
                .where(LOGIN_GIFTS.STARTS_AT.le(at))
                .and(LOGIN_GIFTS.ENDS_AT.gt(at))
                .orderBy(LOGIN_GIFTS.ENDS_AT, LOGIN_GIFTS.SOURCE_URL)
                .fetch()
        val pictures = if (rows.any { it.pictureKey != null }) picturesServed() else false
        return rows.map {
            LoginGiftItem(
                title = it.title!!,
                rewards = rewards(it.rewards!!),
                startsAt = kstText(it.startsAt!!),
                endsAt = kstText(it.endsAt!!),
                sourceUrl = it.sourceUrl!!,
                pictureUrl = if (pictures) assets.urlOf(it.pictureKey) else null,
            )
        }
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
                rewards = rewards(it.rewards!!),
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

    private fun giftView(
        gift: CheckedGift,
        pictures: Boolean,
    ) = GiftView(
        gift.title,
        gift.rewards,
        kstText(gift.startsAt),
        kstText(gift.endsAt),
        gift.pictureKey,
        gift.pictureSourceUrl,
        if (pictures) assets.urlOf(gift.pictureKey) else null,
    )

    private fun rewards(json: JSON): List<CouponReward> = ScheduleDraftJson.mapper.readValue(json.data(), REWARDS)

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

        /** `login_gifts.title` is a varchar(40) (spec 6.2). */
        const val MAX_TITLE = 40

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
