package mollu.archive.schedule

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
 * The strict mapper of the confirmed schedule admin API's bodies ([ScheduleJsonBody]; plan 5): the
 * draft of a notice and the Japan base dates. The same rules as [ScheduleJson.mapper] (unknown
 * fields, missing non-null fields and loose coercion are refused); only the length limit differs,
 * since a draft holds many entries.
 */
object ScheduleDraftJson {
    /**
     * A notice's entries, each a few hundred characters. A backfill from Japan notices may hold a
     * few dozen; this leaves room for several hundred.
     */
    const val MAX_LENGTH = 256 * 1024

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
}
