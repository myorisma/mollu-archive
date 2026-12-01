package mollu.archive.web

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.web.filter.OncePerRequestFilter

/**
 * Until the service is announced (spec 3.4), search engines are kept out. `robots.txt` asks them
 * not to crawl, and this header asks them not to index an address they found some other way.
 */
@ConfigurationProperties("mollu.search-engines")
data class SearchEngineProperties(
    /** True once the service is announced. */
    val allowIndexing: Boolean = false,
)

@Configuration
@EnableConfigurationProperties(SearchEngineProperties::class)
class NoIndexConfig {
    @Bean
    fun noIndexFilter(properties: SearchEngineProperties): OncePerRequestFilter =
        NoIndexFilter(!properties.allowIndexing)
}

class NoIndexFilter(
    private val enabled: Boolean,
) : OncePerRequestFilter() {
    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        if (enabled) response.setHeader("X-Robots-Tag", "noindex, nofollow")
        filterChain.doFilter(request, response)
    }
}
