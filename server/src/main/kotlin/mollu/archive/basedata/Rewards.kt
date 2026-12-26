package mollu.archive.basedata

import com.fasterxml.jackson.annotation.JsonValue
import mollu.archive.basedata.schaledb.SchaleDbParser
import org.springframework.core.io.DefaultResourceLoader
import org.springframework.core.io.Resource
import tools.jackson.core.JacksonException
import tools.jackson.databind.JsonNode
import java.io.IOException
import java.time.LocalDate

/**
 * A reward's kind as SchaleDB writes it in a reward (`["Item", 7, 50]`): `reward_items.kind` and the
 * folder of its picture key (spec 11.1 "Exception: reward item pictures").
 */
enum class RewardKind(
    override val code: String,
    val schaleDb: String,
) : BaseDataCode {
    ITEM("item", "Item"),
    EQUIPMENT("equipment", "Equipment"),
    CURRENCY("currency", "Currency"),
    FURNITURE("furniture", "Furniture"),
    ;

    companion object {
        fun fromCode(code: String): RewardKind? = codeOf<RewardKind>(code)

        fun fromSchaleDb(value: String): RewardKind? = entries.firstOrNull { it.schaleDb == value }
    }
}

/** A 총력전 or 대결전 rank grade (spec 4.1 "순위 보상"), highest first. */
enum class RaidGrade(
    override val code: String,
    /** The grade word of the trophy's SchaleDB furniture `Name`, for matching only (design standard 88.9). */
    val trophyWord: String,
) : BaseDataCode {
    PLATINUM("platinum", "플래티넘"),
    GOLD("gold", "골드"),
    SILVER("silver", "실버"),
    BRONZE("bronze", "브론즈"),
    ;

    companion object {
        fun fromCode(code: String): RaidGrade? = codeOf<RaidGrade>(code)
    }
}

/** The ranking server of a rank reward table (spec 4.1 "순위 보상 data"). */
enum class RankServer(
    @get:JsonValue val code: String,
) {
    KR("kr"),
    JP("jp"),
}

/** One reward of the rank reward file: a SchaleDB kind and id, the amount, and whether it has an end date. */
data class RankReward(
    val kind: RewardKind,
    val id: Int,
    val amount: Int,
    val expires: Boolean,
)

/**
 * One grade of a rank reward table. [fromRank] and [toRank] are null when the band is not known
 * (확인 안 됨); [toRank] alone is null for the last band (and below). [trophies] are the grades of
 * the season boss's trophies this grade gives, each ×1.
 */
data class RankRewardGrade(
    val grade: RaidGrade,
    val fromRank: Int?,
    val toRank: Int?,
    val rewards: List<RankReward>,
    val trophies: List<RaidGrade>,
)

/** The rank rewards of one kind on one ranking server, with the notice they were copied from. */
data class RankRewardTable(
    val content: Content,
    val server: RankServer,
    val notice: String,
    val noticeDate: LocalDate,
    val grades: List<RankRewardGrade>,
)

/**
 * Reads the hand-kept rank reward file (spec 4.1 "순위 보상 data, kept by hand"),
 * `classpath:base-data/rank-rewards.json`: rank rewards are not in SchaleDB and are the same in every
 * season, so the file holds one table per kind and ranking server. No item names: they come from
 * `reward_items`. A notice that changes them is copied in by a code PR.
 *
 * ```json
 * {"tables": [{"content": "total_assault", "server": "kr", "notice": "2612350", "noticeDate": "2024-07-29",
 *   "grades": [{"grade": "platinum", "fromRank": 1, "toRank": 12000,
 *     "rewards": [{"kind": "Currency", "id": 3, "amount": 1200}], "trophies": ["platinum", "gold"]}]}]}
 * ```
 *
 * `expires` is optional (false). Strict: an unknown or missing property, a wrong type, an unknown
 * code, a table twice or a grade out of order fails the whole file with [RankRewardsFileException].
 */
object RankRewardsFile {
    const val LOCATION = "classpath:base-data/rank-rewards.json"

    /** The file in the JAR, read once. */
    val tables: List<RankRewardTable> by lazy { read(DefaultResourceLoader().getResource(LOCATION)) }

    fun read(resource: Resource): List<RankRewardTable> {
        val bytes =
            try {
                resource.inputStream.use { it.readBytes() }
            } catch (e: IOException) {
                throw RankRewardsFileException("rank reward file $resource cannot be read: ${e.message}")
            }
        val root =
            try {
                mapper.readTree(bytes)
            } catch (e: JacksonException) {
                throw RankRewardsFileException("rank reward file: not valid JSON (${e.originalMessage})")
            }
        val tables = root.obj("file", setOf("tables")).list("tables").mapIndexed(::table)
        val keys = tables.map { it.content to it.server }
        if (keys.size != keys.toSet().size) throw RankRewardsFileException("rank reward file: a table is there twice")
        return tables
    }

    private fun table(
        index: Int,
        node: JsonNode,
    ): RankRewardTable {
        val at = "tables[$index]"
        node.obj(at, setOf("content", "server", "notice", "noticeDate", "grades"))
        val grades = node.list("grades", at).mapIndexed { i, grade -> grade(grade, "$at.grades[$i]") }
        if (grades.map { it.grade } != RaidGrade.entries) {
            throw RankRewardsFileException("$at.grades: expected ${RaidGrade.entries.map { it.code }} in that order")
        }
        return RankRewardTable(
            content = node.code("content", at, Content::fromCode),
            server = node.code("server", at) { code -> RankServer.entries.firstOrNull { it.code == code } },
            notice = node.text("notice", at),
            noticeDate =
                runCatching { LocalDate.parse(node.text("noticeDate", at)) }
                    .getOrElse { throw RankRewardsFileException("$at.noticeDate is not a date") },
            grades = grades,
        )
    }

    private fun grade(
        node: JsonNode,
        at: String,
    ): RankRewardGrade {
        node.obj(at, setOf("grade", "fromRank", "toRank", "rewards", "trophies"))
        val from = node.rank("fromRank", at)
        val to = node.rank("toRank", at)
        if (to != null && (from == null || to < from)) {
            throw RankRewardsFileException("$at: toRank without fromRank, or before it")
        }
        return RankRewardGrade(
            grade = node.code("grade", at, RaidGrade::fromCode),
            fromRank = from,
            toRank = to,
            rewards =
                node.list("rewards", at).mapIndexed { i, reward ->
                    val r = "$at.rewards[$i]"
                    reward.obj(r, setOf("kind", "id", "amount", "expires"), optional = setOf("expires"))
                    RankReward(
                        kind = reward.code("kind", r, RewardKind::fromSchaleDb),
                        id = reward.positive("id", r),
                        amount = reward.positive("amount", r),
                        expires =
                            reward.get("expires")?.let {
                                if (!it.isBoolean) throw RankRewardsFileException("$r.expires is not true or false")
                                it.booleanValue()
                            } ?: false,
                    )
                },
            trophies =
                node.list("trophies", at).map {
                    if (!it.isString) throw RankRewardsFileException("$at.trophies has a value that is not text")
                    RaidGrade.fromCode(it.stringValue())
                        ?: throw RankRewardsFileException(
                            "$at.trophies: unknown grade ${it.stringValue().take(MAX_QUOTED)}",
                        )
                },
        )
    }

    private fun JsonNode?.obj(
        at: String,
        names: Set<String>,
        optional: Set<String> = emptySet(),
    ): JsonNode {
        if (this == null || !isObject) throw RankRewardsFileException("$at is not an object")
        val keys = properties().map { it.key }.toSet()
        (keys - names).firstOrNull()?.let {
            throw RankRewardsFileException(
                "$at: unknown property ${it.take(MAX_QUOTED)}",
            )
        }
        (names - optional - keys).firstOrNull()?.let { throw RankRewardsFileException("$at.$it is missing") }
        return this
    }

    private fun JsonNode.list(
        name: String,
        at: String = "file",
    ): List<JsonNode> =
        get(name)?.takeIf { it.isArray }?.values()?.toList()
            ?: throw RankRewardsFileException("$at.$name is not a list")

    private fun JsonNode.text(
        name: String,
        at: String,
    ): String =
        get(name)?.takeIf { it.isString && it.stringValue().isNotBlank() }?.stringValue()
            ?: throw RankRewardsFileException("$at.$name is not text")

    private fun <E> JsonNode.code(
        name: String,
        at: String,
        of: (String) -> E?,
    ): E {
        val text = text(name, at)
        return of(text) ?: throw RankRewardsFileException("$at.$name: unknown value ${text.take(MAX_QUOTED)}")
    }

    private fun JsonNode.positive(
        name: String,
        at: String,
    ): Int =
        get(name)?.takeIf { it.isIntegralNumber && it.canConvertToInt() && it.intValue() > 0 }?.intValue()
            ?: throw RankRewardsFileException("$at.$name is not a whole number above 0")

    private fun JsonNode.rank(
        name: String,
        at: String,
    ): Int? = if (get(name)?.isNull != false) null else positive(name, at)

    private val mapper = SchaleDbParser.mapper
    private const val MAX_QUOTED = 40
}

class RankRewardsFileException(
    message: String,
) : RuntimeException(message)
