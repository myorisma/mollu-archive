package mollu.archive.openapi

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
 * The tactic document's four (plan step 6, section 3).
 */
private val sealedRoots: List<KClass<*>> = listOf(Step::class, Timing::class, Block::class, Target::class)

@Configuration
class OpenApiConfig {
    @Bean
    fun sealedOpenApiCustomizer(): OpenApiCustomizer = SealedOpenApiCustomizer(sealedRoots)

    @Bean
    fun nullableEnumOpenApiCustomizer(): OpenApiCustomizer = NullableEnumOpenApiCustomizer()

    @Bean
    fun jsonObjectOpenApiCustomizer(): OpenApiCustomizer = JsonObjectOpenApiCustomizer()
}
