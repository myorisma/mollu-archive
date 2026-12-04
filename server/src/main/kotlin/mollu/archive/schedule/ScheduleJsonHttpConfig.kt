package mollu.archive.schedule

import org.springframework.boot.http.converter.autoconfigure.ServerHttpMessageConvertersCustomizer
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.MediaType
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter

/**
 * Hands the strict [ScheduleDraftJson.mapper] to the HTTP JSON converter for the confirmed
 * schedule admin API's request bodies ([ScheduleJsonBody]; plan 3.2, 5: unknown fields and loose
 * coercion are refused, as for the tactic document). Every other body keeps Boot's mapper, the
 * answers and the problem+json error included. As TacticJsonHttpConfig.
 */
@Configuration(proxyBeanMethods = false)
class ScheduleJsonHttpConfig {
    @Bean
    fun scheduleJsonConverters(): ServerHttpMessageConvertersCustomizer =
        ServerHttpMessageConvertersCustomizer { builder ->
            builder.configureMessageConverters { converter ->
                if (converter is JacksonJsonHttpMessageConverter) {
                    converter.registerMappersForType(ScheduleJsonBody::class.java) {
                        it[MediaType.APPLICATION_JSON] = ScheduleDraftJson.mapper
                    }
                }
            }
        }
}
