package mollu.archive.web

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.boot.security.autoconfigure.web.servlet.SecurityFilterProperties
import org.springframework.boot.web.servlet.FilterRegistrationBean
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.web.filter.OncePerRequestFilter
import org.springframework.web.util.UrlPathHelper

/** Whether search engines may index the open screens (plan 2026-12-31-search-opening, section 2). */
enum class Indexing {
    /** As before the opening: `robots.txt` refuses every crawler, and every answer is `noindex`. */
    CLOSED,

    /** The open screens ([ScreenPages]) may be indexed. */
    OPEN,

    /** For closing again: crawlers may come in to see that every answer is `noindex` now. */
    LEAVING,
}

@ConfigurationProperties("mollu.search-engines")
data class SearchEngineProperties(
    val indexing: Indexing = Indexing.CLOSED,
)

@Configuration
@EnableConfigurationProperties(SearchEngineProperties::class)
class NoIndexConfig {
    @Bean
    fun noIndexFilter(
        properties: SearchEngineProperties,
        pages: ScreenPages,
    ): FilterRegistrationBean<NoIndexFilter> =
        // Ahead of the security filters, so their own 401 and 403 answers carry the header too.
        FilterRegistrationBean(NoIndexFilter(properties.indexing, pages::page)).apply {
            order = SecurityFilterProperties.DEFAULT_FILTER_ORDER - 1
        }
}

/**
 * Every answer asks search engines not to index it, except an open screen while the switch is
 * open. A screen address ([SpaFallbackResolver.isScreenPath]) that [pageOf] does not know is
 * 404, with the same page: the screen still says what it says now ("없는 주소라 홈으로 왔어요").
 * The status is set before the resource handler writes `index.html`, which keeps it. An open
 * page's head goes to [ScreenHeadTransformer] as a request attribute.
 */
class NoIndexFilter(
    private val indexing: Indexing,
    private val pageOf: (String) -> ScreenPage,
) : OncePerRequestFilter() {
    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        val path = UrlPathHelper.defaultInstance.getPathWithinApplication(request)
        val page =
            if (request.method in PAGE_METHODS && SpaFallbackResolver.isScreenPath(path)) pageOf(path) else null
        val answer = page?.answer
        if (answer == ScreenAnswer.UNKNOWN) response.status = HttpServletResponse.SC_NOT_FOUND
        if (page?.title != null && page.description != null) {
            val canonical = ScreenHead.SITE_URL + ScreenPages.tidy(path)
            request.setAttribute(ScreenHead.ATTRIBUTE, ScreenHead(page.title, page.description, canonical))
        }
        if (answer != ScreenAnswer.OPEN || indexing != Indexing.OPEN) {
            response.setHeader("X-Robots-Tag", "noindex, nofollow")
        }
        filterChain.doFilter(request, response)
    }

    private companion object {
        val PAGE_METHODS = setOf("GET", "HEAD")
    }
}
