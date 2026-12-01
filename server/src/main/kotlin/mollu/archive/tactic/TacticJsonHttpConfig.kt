package mollu.archive.tactic

import mollu.archive.tactic.document.TacticJson
import org.springframework.boot.http.converter.autoconfigure.ServerHttpMessageConvertersCustomizer
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.MediaType
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter

/**
 * Hands the strict [TacticJson.mapper] to the HTTP JSON converter for the tactic API's bodies
 * (plan step 6, section 4 "어디에 붙이는가" 1; spec 10, step 6, note 1). Every type that implements
 * [TacticJsonBody] is read and written with it; every other body keeps Boot's mapper.
 *
 * Registered for application/json only. A registered type with another media type gets no mapper
 * at all from this converter, so the error body [TacticProblem] (application/problem+json) must not
 * implement [TacticJsonBody]: Boot's mapper writes it.
 *
 * `configureMessageConverters` applies to the converters the builder ends up with, Boot's JSON
 * converter included, whatever the order of the customizers.
 */
@Configuration(proxyBeanMethods = false)
class TacticJsonHttpConfig {
    @Bean
    fun tacticJsonConverters(): ServerHttpMessageConvertersCustomizer =
        ServerHttpMessageConvertersCustomizer { builder ->
            builder.configureMessageConverters { converter ->
                if (converter is JacksonJsonHttpMessageConverter) {
                    converter.registerMappersForType(TacticJsonBody::class.java) {
                        it[MediaType.APPLICATION_JSON] = TacticJson.mapper
                    }
                }
            }
        }
}
