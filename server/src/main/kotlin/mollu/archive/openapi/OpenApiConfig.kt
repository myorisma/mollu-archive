package mollu.archive.openapi

import io.swagger.v3.oas.models.media.Schema
import mollu.archive.schedule.ScheduleEntryInput
import mollu.archive.tactic.document.Block
import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.Target
import mollu.archive.tactic.document.Timing
import org.springdoc.core.customizers.OpenApiCustomizer
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import kotlin.reflect.KClass

/**
 * The one place that lists the sealed roots. A new subtype needs no change here.
 * The tactic document's four (plan step 6, section 3), and the confirmed schedule's entry.
 */
private val sealedRoots: List<KClass<*>> =
    listOf(Step::class, Timing::class, Block::class, Target::class, ScheduleEntryInput::class)

@Configuration
class OpenApiConfig {
    @Bean
    fun sealedOpenApiCustomizer(): OpenApiCustomizer = SealedOpenApiCustomizer(sealedRoots)

    @Bean
    fun nullableEnumOpenApiCustomizer(): OpenApiCustomizer = NullableEnumOpenApiCustomizer()

    @Bean
    fun jsonObjectOpenApiCustomizer(): OpenApiCustomizer = JsonObjectOpenApiCustomizer()

    @Bean
    fun myTacticFiltersOpenApiCustomizer(): OpenApiCustomizer = MyTacticFiltersOpenApiCustomizer()

    /** `GET /icons` `school` values are null without a shown emblem; springdoc writes a map's values non-null. */
    @Bean
    fun iconsSchoolOpenApiCustomizer(): OpenApiCustomizer =
        OpenApiCustomizer { api ->
            val school =
                api.components
                    ?.schemas
                    ?.get("IconsResponse")
                    ?.properties
                    ?.get("school")
            (school?.additionalProperties as? Schema<*>)?.types = setOf("string", "null")
        }
}
