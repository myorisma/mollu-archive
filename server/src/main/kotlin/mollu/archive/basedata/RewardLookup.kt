package mollu.archive.basedata

import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.DetailPictureKind
import mollu.archive.jooq.tables.references.DETAIL_PICTURES
import mollu.archive.jooq.tables.references.REWARD_ITEMS
import org.jooq.DSLContext
import org.jooq.impl.DSL

/** The picture kind of each reward kind: `items/reward/<kind>/` (spec 11.1 "Exception: reward item pictures"). */
internal val REWARD_PICTURE_KINDS =
    mapOf(
        RewardKind.ITEM to DetailPictureKind.REWARD_ITEM,
        RewardKind.EQUIPMENT to DetailPictureKind.REWARD_EQUIPMENT,
        RewardKind.CURRENCY to DetailPictureKind.REWARD_CURRENCY,
        RewardKind.FURNITURE to DetailPictureKind.REWARD_FURNITURE,
    )

/**
 * The Korean names of [wanted] from `reward_items`; none while `game_text_hidden` `rewards` is on
 * (spec 11.1 "Exception: 점수 보상 item names"). The boss page and the event stage details share it.
 */
internal fun rewardNames(
    dsl: DSLContext,
    wanted: Collection<Pair<RewardKind, Int>>,
): Map<Pair<RewardKind, Int>, String> {
    if (wanted.isEmpty() || BaseDataTables(dsl).rewardsHidden()) return emptyMap()
    val t = REWARD_ITEMS
    return dsl
        .select(t.KIND, t.ITEM_ID, t.NAME)
        .from(t)
        .where(DSL.row(t.KIND, t.ITEM_ID).`in`(wanted.distinct().map { DSL.row(it.first.code, it.second) }))
        .fetch()
        .associate { (code<RewardKind>(it.value1()) to it.value2()!!) to it.value3()!! }
}

/**
 * The shown URL of each wanted (picture kind value, code) with a filled row, as the student detail's
 * pictures: none for a row taken down, nor for a kind whose prefix is taken down.
 */
internal fun detailPictureUrls(
    dsl: DSLContext,
    assets: AssetsProperties,
    wanted: Collection<Pair<String, String>>,
): Map<Pair<String, String>, String> {
    if (wanted.isEmpty()) return emptyMap()
    val p = DETAIL_PICTURES
    val rows =
        dsl
            .select(p.KIND, p.CODE, p.STORAGE_KEY)
            .from(p)
            .where(
                DSL.row(p.KIND, p.CODE).`in`(wanted.distinct().map { DSL.row(it.first, it.second) }),
                p.TAKEN_DOWN.isFalse,
                p.STORAGE_KEY.isNotNull,
            ).fetch()
    val kinds = DetailPictureKind.entries.filter { kind -> wanted.any { it.first == kind.value } }
    val takenDown = AssetTakedown.takenDownOf(dsl, kinds.map { it.prefix })
    val hidden = kinds.filter { it.prefix in takenDown }.map { it.value }
    return rows
        .filter { it.value1() !in hidden }
        .associate { (it.value1()!! to it.value2()!!) to assets.urlOf(it.value3())!! }
}
