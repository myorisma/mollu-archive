package mollu.archive.picture

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.security.SecurityProblems
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.boot.web.servlet.FilterRegistrationBean
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.Ordered
import org.springframework.http.HttpStatus
import org.springframework.web.filter.OncePerRequestFilter
import org.springframework.web.util.UrlPathHelper

/**
 * Only the card picture upload takes `multipart/form-data` (card pictures plan 4): the multipart
 * limits are 8 MiB for it, and every other request with a multipart body is answered 415 here,
 * first of all filters, before anything reads the body. So no other endpoint parses parts or
 * writes their temporary files.
 */
class MultipartOnlyForPicturesFilter : OncePerRequestFilter() {
    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        chain: FilterChain,
    ) {
        val multipart =
            request.contentType
                ?.trim()
                ?.lowercase()
                ?.startsWith("multipart/") == true
        if (multipart && !isPictureUpload(request)) {
            SecurityProblems.write(
                response,
                HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                UNSUPPORTED_MEDIA_TYPE,
                "Only the card picture upload takes multipart bodies.",
            )
            return
        }
        chain.doFilter(request, response)
    }

    private fun isPictureUpload(request: HttpServletRequest): Boolean =
        request.method == "POST" && UPLOAD_PATH.matches(UrlPathHelper.defaultInstance.getPathWithinApplication(request))

    companion object {
        const val UNSUPPORTED_MEDIA_TYPE = "unsupportedMediaType"

        /** `POST /api/v1/tactics/{publicId}/pictures`. */
        private val UPLOAD_PATH = Regex("^/api/v1/tactics/[^/]+/pictures$")
    }
}

@Configuration(proxyBeanMethods = false)
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class MultipartOnlyForPicturesConfiguration {
    @Bean
    fun multipartOnlyForPicturesFilter(): FilterRegistrationBean<MultipartOnlyForPicturesFilter> =
        FilterRegistrationBean(MultipartOnlyForPicturesFilter()).apply { order = Ordered.HIGHEST_PRECEDENCE }
}
