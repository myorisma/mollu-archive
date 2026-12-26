package mollu.archive.schedule

import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadConstraints
import tools.jackson.core.StreamReadFeature
import tools.jackson.core.json.JsonFactory
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.MapperFeature
import tools.jackson.databind.cfg.CoercionAction
import tools.jackson.databind.cfg.CoercionInputShape
import tools.jackson.databind.cfg.EnumFeature
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.type.LogicalType
import tools.jackson.module.kotlin.KotlinModule

/**
 * The one strict mapper of schedule `details` (plan 3.2): unknown fields, missing non-null fields
 * and loose coercion are rejected, as with the tactic document (TacticJson, spec 6.5-11). It is
 * built from Jackson 3's defaults, not from Boot's mapper, so a `spring.jackson.*` setting cannot
 * loosen it. Null inside a list (`[null]` for an ID) is rejected too: the Kotlin module's strict
 * null checks are on by default (ScheduleJsonTest checks it).
 */
object ScheduleJson {
    /** A details object is a few hundred characters; anything far larger is not one. */
    const val MAX_LENGTH = 16 * 1024

    private const val MAX_NESTING_DEPTH = 8

    private const val MAX_NUMBER_LENGTH = 32

    private val factory: JsonFactory =
        JsonFactory
            .builder()
            .streamReadConstraints(
                StreamReadConstraints
                    .builder()
                    .maxDocumentLength(MAX_LENGTH.toLong())
                    .maxNestingDepth(MAX_NESTING_DEPTH)
                    .maxNumberLength(MAX_NUMBER_LENGTH)
                    .build(),
            ).build()

    val mapper: JsonMapper =
        JsonMapper
            .builder(factory)
            .addModule(KotlinModule.Builder().build())
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
            .enable(EnumFeature.FAIL_ON_NUMBERS_FOR_ENUMS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
            .withCoercionConfig(LogicalType.Textual) {
                it.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
                it.setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
                it.setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail)
            }.build()

    /** The kinds the daily record holds (`schedule_observations`, plan 3.3). */
    val RECORDED_KINDS: Set<ScheduleKind> =
        setOf(ScheduleKind.PICKUP, ScheduleKind.TIME_ATTACK, ScheduleKind.MULTI_FLOOR_RAID)

    /** The details type of [kind]. */
    fun detailsType(kind: ScheduleKind): Class<out ScheduleDetails> =
        when (kind) {
            ScheduleKind.MAIN_STORY -> MainStoryDetails::class.java
            ScheduleKind.EVENT -> EventDetails::class.java
            ScheduleKind.TIME_ATTACK -> TimeAttackDetails::class.java
            ScheduleKind.TOTAL_ASSAULT -> TotalAssaultDetails::class.java
            ScheduleKind.GRAND_ASSAULT -> GrandAssaultDetails::class.java
            ScheduleKind.MULTI_FLOOR_RAID -> MultiFloorRaidDetails::class.java
            ScheduleKind.PICKUP -> PickupDetails::class.java
            ScheduleKind.RECOLLECT -> RecollectDetails::class.java
            ScheduleKind.TACTICAL_CHALLENGE -> TacticalChallengeDetails::class.java
            ScheduleKind.MAINTENANCE -> MaintenanceDetails::class.java
            ScheduleKind.CAMPAIGN -> CampaignDetails::class.java
            ScheduleKind.OTHER -> OtherDetails::class.java
        }

    /** The kind whose details [details] are. */
    fun kindOf(details: ScheduleDetails): ScheduleKind =
        when (details) {
            is MainStoryDetails -> ScheduleKind.MAIN_STORY
            is EventDetails -> ScheduleKind.EVENT
            is TimeAttackDetails -> ScheduleKind.TIME_ATTACK
            is TotalAssaultDetails -> ScheduleKind.TOTAL_ASSAULT
            is GrandAssaultDetails -> ScheduleKind.GRAND_ASSAULT
            is MultiFloorRaidDetails -> ScheduleKind.MULTI_FLOOR_RAID
            is PickupDetails -> ScheduleKind.PICKUP
            is RecollectDetails -> ScheduleKind.RECOLLECT
            is TacticalChallengeDetails -> ScheduleKind.TACTICAL_CHALLENGE
            MaintenanceDetails -> ScheduleKind.MAINTENANCE
            is CampaignDetails -> ScheduleKind.CAMPAIGN
            is OtherDetails -> ScheduleKind.OTHER
        }

    /**
     * Reads the details of a [kind] row. Throws [UnreadableDetailsException] when [json] does not
     * have that kind's shape or breaks one of its rules.
     */
    fun read(
        kind: ScheduleKind,
        json: String,
    ): ScheduleDetails =
        try {
            mapper.readValue(json, detailsType(kind))
        } catch (e: JacksonException) {
            throw UnreadableDetailsException(kind, e)
        } catch (e: IllegalArgumentException) {
            // A rule of the details type's init block, when Jackson does not wrap it.
            throw UnreadableDetailsException(kind, e)
        }

    fun write(details: ScheduleDetails): String = mapper.writeValueAsString(details)
}

/**
 * Stored or offered details that do not read as their kind. The message names the kind and the
 * error type only, not the content.
 */
class UnreadableDetailsException(
    val kind: ScheduleKind,
    cause: Throwable,
) : RuntimeException("unreadable ${kind.code} details: ${cause.javaClass.simpleName}", cause)
