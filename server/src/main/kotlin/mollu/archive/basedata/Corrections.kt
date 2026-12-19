package mollu.archive.basedata

import mollu.archive.basedata.schaledb.SeasonKey
import tools.jackson.databind.JsonNode
import java.time.Instant
import java.time.format.DateTimeParseException

/** `base_data_corrections.entity`. */
enum class BaseDataEntity(
    override val code: String,
) : BaseDataCode {
    STUDENT("student"),
    BOSS("boss"),
    SEASON("season"),
    ;

    /** The fields a correction may change. Keys and `image_key` are not among them. */
    val fields: List<CorrectableField<*>>
        get() =
            when (this) {
                STUDENT -> StudentField.entries
                BOSS -> BossField.entries
                SEASON -> SeasonField.entries
            }

    fun field(name: String): CorrectableField<*>? = fields.firstOrNull { it.fieldName == name }

    /** Why [key] cannot be the key of this entity, or null when it can. */
    fun keyProblem(key: String): String? {
        val valid =
            when (this) {
                STUDENT -> key.toIntOrNull()?.let { it > 0 && it.toString() == key } == true
                BOSS -> key.isNotBlank() && key.none(Char::isWhitespace) && key.length <= BaseDataLimits.BOSS_KEY
                SEASON -> parseSeasonKey(key) != null
            }
        return if (valid) null else KEY_RULES.getValue(this)
    }

    companion object {
        private val KEY_RULES =
            mapOf(
                STUDENT to "a student key is a positive student ID",
                BOSS to "a boss key is 1 to ${BaseDataLimits.BOSS_KEY} characters without spaces",
                SEASON to "a season key is region/content/SeasonId, as jp/total_assault/98",
            )

        fun fromCode(code: String): BaseDataEntity? = codeOf<BaseDataEntity>(code)
    }
}

/** `base_data_corrections.origin`. An `admin` row wins over a `file` row with the same key. */
enum class CorrectionOrigin(
    override val code: String,
) : BaseDataCode {
    FILE("file"),
    ADMIN("admin"),
    ;

    companion object {
        fun fromCode(code: String): CorrectionOrigin? = codeOf<CorrectionOrigin>(code)
    }
}

/**
 * One row of `base_data_corrections`: [field] of the row [entityKey] is [value].
 *
 * [field] is kept as written, so that an unknown field can be reported instead of lost. [value]
 * is JSON; JSON null means "corrected to empty". Check a correction with
 * [BaseDataValidator.checkCorrection] before it is merged.
 */
data class Correction(
    val entity: BaseDataEntity,
    val entityKey: String,
    val field: String,
    val value: JsonNode,
    val origin: CorrectionOrigin,
    val note: String? = null,
) {
    override fun toString(): String = "${entity.code} $entityKey $field"
}

/** Column sizes of the base data tables (V2), checked before anything is written. */
object BaseDataLimits {
    const val NAME = 100
    const val BOSS_KEY = 32
    const val SEASON_DISPLAY = 16
    const val IMAGE_SOURCE_URL = 500

    /** `students.form_no`: `students_form_no_check` (V6). */
    val FORM_NO = 1..2

    /** A student ID, as `students.linked_student_id` holds one. */
    val STUDENT_ID = 1..Int.MAX_VALUE

    /** `base_data_corrections.entity_key`, `.field`, `.note`. */
    const val CORRECTION_KEY = 64
    const val CORRECTION_FIELD = 32
    const val CORRECTION_NOTE = 500
}

/** `jp/total_assault/98` back to a [SeasonKey]. Null when the text is not one. */
fun parseSeasonKey(text: String): SeasonKey? {
    val parts = text.split('/')
    if (parts.size != 3) return null
    val region = Region.fromCode(parts[0]) ?: return null
    val content = Content.fromCode(parts[1]) ?: return null
    val externalId = parts[2].toIntOrNull()?.takeIf { it.toString() == parts[2] } ?: return null
    return SeasonKey(region, content, externalId)
}

/** A correction value that does not fit its field. */
class InvalidCorrectionValueException(
    override val message: String,
) : RuntimeException(message)

/**
 * The JSON shape of a correction value and the Kotlin value it becomes. JSON null is handled by
 * [CorrectableField.read]; [read] sees only other values.
 */
sealed class ValueType {
    /** What the value looks like, for error messages. */
    abstract val description: String

    /** Throws [InvalidCorrectionValueException] when [node] does not fit. */
    abstract fun read(node: JsonNode): Any

    /** Rules a typed value must still keep (stage 2). Null when [value] keeps them. */
    open fun problem(value: Any): String? = null

    protected fun invalid(): Nothing = throw InvalidCorrectionValueException("is not $description")

    class Text(
        private val maxLength: Int,
    ) : ValueType() {
        override val description = "text of 1 to $maxLength characters"

        override fun read(node: JsonNode): Any {
            if (!node.isString) invalid()
            val text = node.stringValue()
            problem(text)?.let { throw InvalidCorrectionValueException(it) }
            return text
        }

        override fun problem(value: Any): String? {
            val text = value as String
            return when {
                text.isBlank() -> "is empty"
                text.length > maxLength -> "is longer than $maxLength characters"
                else -> null
            }
        }
    }

    /** A whole number in [range], as `1`; not `1.0` and not `"1"`. */
    class WholeNumber(
        private val range: IntRange,
    ) : ValueType() {
        override val description = "a whole number from ${range.first} to ${range.last}"

        override fun read(node: JsonNode): Any {
            if (!node.isInt) invalid()
            val value = node.intValue()
            problem(value)?.let { throw InvalidCorrectionValueException(it) }
            return value
        }

        override fun problem(value: Any): String? = if (value as Int in range) null else "is not $description"
    }

    data object Bool : ValueType() {
        override val description = "true or false"

        override fun read(node: JsonNode): Any = if (node.isBoolean) node.booleanValue() else invalid()
    }

    /**
     * An ISO-8601 instant as text, as `"2026-11-20T02:00:00Z"`, to the microsecond at most:
     * `timestamptz` keeps microseconds, and a finer value would read back different and be
     * written again on every run.
     */
    data object Timestamp : ValueType() {
        override val description = "an ISO-8601 instant such as \"2026-11-20T02:00:00Z\""

        private const val NANOS_PER_MICRO = 1_000

        override fun read(node: JsonNode): Any {
            if (!node.isString) invalid()
            val instant =
                try {
                    Instant.parse(node.stringValue())
                } catch (_: DateTimeParseException) {
                    invalid()
                }
            problem(instant)?.let { throw InvalidCorrectionValueException(it) }
            return instant
        }

        override fun problem(value: Any): String? =
            if ((value as Instant).nano % NANOS_PER_MICRO != 0) "is finer than a microsecond" else null
    }

    /** One lowercase code of [codes]. */
    class Code(
        private val codes: List<BaseDataCode>,
    ) : ValueType() {
        override val description = "one of ${codes.joinToString { it.code }}"

        override fun read(node: JsonNode): Any = readCode(node, codes) ?: invalid()
    }

    /** A non-empty list of distinct codes of [codes]. Read in the declaration order of [codes]. */
    class CodeList(
        private val codes: List<BaseDataCode>,
    ) : ValueType() {
        override val description = "a non-empty list of distinct codes of ${codes.joinToString { it.code }}"

        override fun read(node: JsonNode): Any {
            if (!node.isArray) invalid()
            val values = node.values().map { readCode(it, codes) ?: invalid() }
            problem(values)?.let { throw InvalidCorrectionValueException(it) }
            return values.sortedBy(codes::indexOf)
        }

        override fun problem(value: Any): String? {
            val values = value as List<*>
            return when {
                values.isEmpty() -> "is an empty list"
                values.size != values.toSet().size -> "has the same code twice"
                else -> null
            }
        }
    }

    /**
     * An object from codes of [keys] to codes of [values], possibly empty. Read in [keys] order.
     * Whether a season may have it empty is a stage 2 rule ([BaseDataValidator.checkEffective]).
     */
    class CodeMap(
        private val keys: List<BaseDataCode>,
        private val values: List<BaseDataCode>,
    ) : ValueType() {
        override val description =
            "an object from ${keys.joinToString { it.code }} to ${values.joinToString { it.code }}"

        override fun read(node: JsonNode): Any {
            if (!node.isObject) invalid()
            return node
                .properties()
                .map { (name, value) ->
                    val key = keys.firstOrNull { it.code == name } ?: invalid()
                    key to (readCode(value, values) ?: invalid())
                }.sortedBy { keys.indexOf(it.first) }
                .toMap(LinkedHashMap())
        }
    }

    protected fun readCode(
        node: JsonNode,
        codes: List<BaseDataCode>,
    ): BaseDataCode? = if (node.isString) codes.firstOrNull { it.code == node.stringValue() } else null
}

/**
 * One field of [F] that a correction may change (plan step 3, section 4). The enums below are
 * the allow lists; [fieldName] is the camelCase name used in corrections and in the API.
 */
interface CorrectableField<F : BaseDataFacts> {
    val fieldName: String
    val type: ValueType

    /** Whether the field takes JSON null ("corrected to empty"). */
    val nullable: Boolean

    fun get(facts: F): Any?

    /** [value] comes from [read]. */
    fun set(
        facts: F,
        value: Any?,
    ): F

    /** The Kotlin value of a correction. Throws [InvalidCorrectionValueException]. */
    fun read(node: JsonNode): Any? {
        if (node.isNull) {
            if (!nullable) throw InvalidCorrectionValueException("must not be null")
            return null
        }
        return type.read(node)
    }
}

enum class StudentField(
    override val fieldName: String,
    override val type: ValueType,
    override val nullable: Boolean = false,
) : CorrectableField<StudentFacts> {
    NAME("name", ValueType.Text(BaseDataLimits.NAME)),
    ROLE("role", ValueType.Code(Role.entries)),
    ATTACK_TYPE("attackType", ValueType.Code(AttackType.entries)),
    DEFENSE_TYPE("defenseType", ValueType.Code(ArmorType.entries)),
    TACTIC_ROLE("tacticRole", ValueType.Code(TacticRole.entries), nullable = true),
    RELEASED_JP("releasedJp", ValueType.Bool),
    RELEASED_GLOBAL("releasedGlobal", ValueType.Bool),
    IMAGE_SOURCE_URL("imageSourceUrl", ValueType.Text(BaseDataLimits.IMAGE_SOURCE_URL), nullable = true),

    /** Only corrections set it: the import leaves it empty (plan step 8, section 3.6). */
    FORM_NO("formNo", ValueType.WholeNumber(BaseDataLimits.FORM_NO), nullable = true),
    HAS_UNIQUE_ITEM("hasUniqueItem", ValueType.Bool),

    /** Another student ID; the import empties one that names no student or the student itself. */
    LINKED_STUDENT_ID("linkedStudentId", ValueType.WholeNumber(BaseDataLimits.STUDENT_ID), nullable = true),

    /** The global recruit kind; a correction fixes a SchaleDB value that is wrong or missing. */
    RECRUIT_KIND("recruitKind", ValueType.Code(RecruitKind.entries), nullable = true),
    ;

    override fun get(facts: StudentFacts): Any? =
        when (this) {
            NAME -> facts.name
            ROLE -> facts.role
            ATTACK_TYPE -> facts.attackType
            DEFENSE_TYPE -> facts.defenseType
            TACTIC_ROLE -> facts.tacticRole
            RELEASED_JP -> facts.releasedJp
            RELEASED_GLOBAL -> facts.releasedGlobal
            IMAGE_SOURCE_URL -> facts.imageSourceUrl
            FORM_NO -> facts.formNo
            HAS_UNIQUE_ITEM -> facts.hasUniqueItem
            LINKED_STUDENT_ID -> facts.linkedStudentId
            RECRUIT_KIND -> facts.recruitKind
        }

    override fun set(
        facts: StudentFacts,
        value: Any?,
    ): StudentFacts =
        when (this) {
            NAME -> facts.copy(name = value as String)
            ROLE -> facts.copy(role = value as Role)
            ATTACK_TYPE -> facts.copy(attackType = value as AttackType)
            DEFENSE_TYPE -> facts.copy(defenseType = value as ArmorType)
            TACTIC_ROLE -> facts.copy(tacticRole = value as TacticRole?)
            RELEASED_JP -> facts.copy(releasedJp = value as Boolean)
            RELEASED_GLOBAL -> facts.copy(releasedGlobal = value as Boolean)
            IMAGE_SOURCE_URL -> facts.copy(imageSourceUrl = value as String?)
            FORM_NO -> facts.copy(formNo = value as Int?)
            HAS_UNIQUE_ITEM -> facts.copy(hasUniqueItem = value as Boolean)
            LINKED_STUDENT_ID -> facts.copy(linkedStudentId = value as Int?)
            RECRUIT_KIND -> facts.copy(recruitKind = value as RecruitKind?)
        }
}

enum class BossField(
    override val fieldName: String,
    override val type: ValueType,
    override val nullable: Boolean = false,
) : CorrectableField<BossFacts> {
    NAME("name", ValueType.Text(BaseDataLimits.NAME)),
    SUPPORTS_TOTAL_ASSAULT("supportsTotalAssault", ValueType.Bool),
    SUPPORTS_GRAND_ASSAULT("supportsGrandAssault", ValueType.Bool),
    ARMOR_TYPE("armorType", ValueType.Code(ArmorType.entries)),
    SUB_ARMOR_TYPE("subArmorType", ValueType.Code(ArmorType.entries), nullable = true),
    TERRAINS("terrains", ValueType.CodeList(Terrain.entries)),
    MAX_DIFFICULTY_JP("maxDifficultyJp", ValueType.Code(Difficulty.entries), nullable = true),
    MAX_DIFFICULTY_GLOBAL("maxDifficultyGlobal", ValueType.Code(Difficulty.entries), nullable = true),
    ATTACK_TYPE("attackType", ValueType.Code(BossAttackType.entries), nullable = true),
    ATTACK_TYPE_INSANE("attackTypeInsane", ValueType.Code(BossAttackType.entries), nullable = true),
    ;

    override fun get(facts: BossFacts): Any? =
        when (this) {
            NAME -> facts.name
            SUPPORTS_TOTAL_ASSAULT -> facts.supportsTotalAssault
            SUPPORTS_GRAND_ASSAULT -> facts.supportsGrandAssault
            ARMOR_TYPE -> facts.armorType
            SUB_ARMOR_TYPE -> facts.subArmorType
            TERRAINS -> facts.terrains
            MAX_DIFFICULTY_JP -> facts.maxDifficultyJp
            MAX_DIFFICULTY_GLOBAL -> facts.maxDifficultyGlobal
            ATTACK_TYPE -> facts.attackType
            ATTACK_TYPE_INSANE -> facts.attackTypeInsane
        }

    @Suppress("UNCHECKED_CAST")
    override fun set(
        facts: BossFacts,
        value: Any?,
    ): BossFacts =
        when (this) {
            NAME -> facts.copy(name = value as String)
            SUPPORTS_TOTAL_ASSAULT -> facts.copy(supportsTotalAssault = value as Boolean)
            SUPPORTS_GRAND_ASSAULT -> facts.copy(supportsGrandAssault = value as Boolean)
            ARMOR_TYPE -> facts.copy(armorType = value as ArmorType)
            SUB_ARMOR_TYPE -> facts.copy(subArmorType = value as ArmorType?)
            TERRAINS -> facts.copy(terrains = value as List<Terrain>)
            MAX_DIFFICULTY_JP -> facts.copy(maxDifficultyJp = value as Difficulty?)
            MAX_DIFFICULTY_GLOBAL -> facts.copy(maxDifficultyGlobal = value as Difficulty?)
            ATTACK_TYPE -> facts.copy(attackType = value as BossAttackType?)
            ATTACK_TYPE_INSANE -> facts.copy(attackTypeInsane = value as BossAttackType?)
        }
}

enum class SeasonField(
    override val fieldName: String,
    override val type: ValueType,
    override val nullable: Boolean = false,
) : CorrectableField<SeasonFacts> {
    SEASON_DISPLAY("seasonDisplay", ValueType.Text(BaseDataLimits.SEASON_DISPLAY)),

    /** Must name a boss of this run (stage 2). */
    BOSS_KEY("bossKey", ValueType.Text(BaseDataLimits.BOSS_KEY)),
    TERRAIN("terrain", ValueType.Code(Terrain.entries)),
    STARTS_AT("startsAt", ValueType.Timestamp),
    ENDS_AT("endsAt", ValueType.Timestamp),

    /** `{"heavy": "torment", ...}`: the armor types of the season and how far each is open. */
    ARMOR_TYPES("armorTypes", ValueType.CodeMap(ArmorType.entries, Difficulty.entries)),
    ;

    override fun get(facts: SeasonFacts): Any? =
        when (this) {
            SEASON_DISPLAY -> facts.seasonDisplay
            BOSS_KEY -> facts.bossKey
            TERRAIN -> facts.terrain
            STARTS_AT -> facts.startsAt
            ENDS_AT -> facts.endsAt
            ARMOR_TYPES -> facts.armorTypes
        }

    @Suppress("UNCHECKED_CAST")
    override fun set(
        facts: SeasonFacts,
        value: Any?,
    ): SeasonFacts =
        when (this) {
            SEASON_DISPLAY -> facts.copy(seasonDisplay = value as String)
            BOSS_KEY -> facts.copy(bossKey = value as String)
            TERRAIN -> facts.copy(terrain = value as Terrain)
            STARTS_AT -> facts.copy(startsAt = value as Instant)
            ENDS_AT -> facts.copy(endsAt = value as Instant)
            ARMOR_TYPES -> facts.copy(armorTypes = value as Map<ArmorType, Difficulty>)
        }
}

/** The field of [this] facts' entity called [name]. Safe: each entity lists only its own fields. */
@Suppress("UNCHECKED_CAST")
internal fun <F : BaseDataFacts> F.correctableField(name: String): CorrectableField<F>? =
    entity().field(name) as CorrectableField<F>?

@Suppress("UNCHECKED_CAST")
internal fun <F : BaseDataFacts> F.correctableFields(): List<CorrectableField<F>> =
    entity().fields as List<CorrectableField<F>>
