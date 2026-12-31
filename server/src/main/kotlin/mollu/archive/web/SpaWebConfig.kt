package mollu.archive.web

import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import mollu.archive.assets.AssetsProperties
import mollu.archive.assets.LocalFolderAssetStore
import org.springframework.context.annotation.Configuration
import org.springframework.core.io.Resource
import org.springframework.http.CacheControl
import org.springframework.web.servlet.HandlerInterceptor
import org.springframework.web.servlet.config.annotation.InterceptorRegistry
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer
import org.springframework.web.servlet.resource.PathResourceResolver
import java.time.Duration

/**
 * Serves the web build that the JAR carries in `static/`, and in development and tests the local
 * asset store.
 *
 * The screen is a single page: addresses such as `/tactics/abc` exist only in the browser. When
 * no file matches, the answer is `index.html` and the screen's own router takes over. Paths that
 * are not screen addresses still end in 404, and so does a missing file such as `/favicon.ico` or
 * `/old-build.js`: a browser or crawler that asks for a file must not get the page instead.
 *
 * Caching: files under `/assets/` carry a content hash in their name (Vite), so a browser may keep
 * them for good. Everything else, `index.html` above all, is checked with the server every time.
 * Otherwise a browser could hold an old `index.html` that points at build files a new release no
 * longer has.
 *
 * Assets (plan step 4, section 10): with a `file:` store the app serves the store's `objects/`
 * folder under `/images/` (the checked `mollu.assets.base-url`), so that an `imageUrl` opens in
 * development and in the browser test. Asset keys carry a content hash too, so these files are
 * also kept for good. `STOP` and `.tmp/` sit beside `objects/`, never inside it, so they have no
 * address. With an `s3://` store the CDN serves the assets and the app serves nothing under
 * `/images/`: such a path is 404 ([SpaFallbackResolver]).
 */
@Configuration
class SpaWebConfig(
    private val assets: AssetsProperties,
) : WebMvcConfigurer {
    override fun addResourceHandlers(registry: ResourceHandlerRegistry) {
        // resourceChain(false): no resolver cache. With the fallback every address ever asked for
        // would become a cache entry, and that cache has no size limit.
        registry
            .addResourceHandler("/assets/**")
            .addResourceLocations("classpath:/static/assets/")
            .setCacheControl(immutable)
            .resourceChain(false)
        if (assets.isLocal) {
            // storeRoot always ends with "/": without it Spring would read the last folder as a file.
            registry
                .addResourceHandler("${assets.baseUrl}**")
                .addResourceLocations("${assets.storeRoot}${LocalFolderAssetStore.OBJECTS}/")
                .setCacheControl(immutable)
                .resourceChain(false)
        }
        registry
            .addResourceHandler("/**")
            .addResourceLocations("classpath:/static/")
            .setCacheControl(CacheControl.noCache())
            .resourceChain(false)
            .addResolver(SpaFallbackResolver())
            .addTransformer(ScreenHeadTransformer())
    }

    /**
     * The local store's files are served on the app's own origin, so they get the CSP the CDN sends
     * (assets.tf, Caddyfile.assets): an asset opened as a document runs nothing (the brand SVG too).
     */
    override fun addInterceptors(registry: InterceptorRegistry) {
        if (!assets.isLocal) return
        registry
            .addInterceptor(
                object : HandlerInterceptor {
                    override fun preHandle(
                        request: HttpServletRequest,
                        response: HttpServletResponse,
                        handler: Any,
                    ): Boolean {
                        response.setHeader("Content-Security-Policy", ASSET_CSP)
                        return true
                    }
                },
            ).addPathPatterns("${assets.baseUrl}**")
    }

    private companion object {
        /** The assets host's CSP (CloudFront's response headers policy and Caddy's asset_headers). */
        const val ASSET_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        val immutable: CacheControl = CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable()
    }
}

class SpaFallbackResolver : PathResourceResolver() {
    override fun getResource(
        resourcePath: String,
        location: Resource,
    ): Resource? =
        super.getResource(resourcePath, location)
            ?: if (isScreenPath(resourcePath)) super.getResource("index.html", location) else null

    companion object {
        // API paths, the OpenAPI document, the hashed build files, the asset path (served from the
        // local store, or not at all with an S3 store) and the start of a social login never fall
        // back. Without Google settings there is no login filter, and /oauth2/authorization/google
        // must then be 404, not the screen.
        private val notScreen = setOf("api", "v3", "assets", "oauth2", AssetsProperties.LOCAL_BASE_URL.trim('/'))

        // Endings of files a browser or crawler asks for by name. A screen address may still hold a
        // dot (`/tactics/abc.def`), so only these endings count as files.
        private val fileEndings =
            setOf(
                "js",
                "mjs",
                "css",
                "map",
                "json",
                "txt",
                "xml",
                "html",
                "htm",
                "ico",
                "png",
                "jpg",
                "jpeg",
                "gif",
                "svg",
                "webp",
                "avif",
                "woff",
                "woff2",
                "ttf",
                "webmanifest",
                "php",
            )

        fun isScreenPath(resourcePath: String): Boolean {
            val path = resourcePath.trimStart('/')
            if (path.substringBefore('/') in notScreen) return false
            val ending = path.substringAfterLast('/').substringAfterLast('.', "")
            return ending.lowercase() !in fileEndings
        }
    }
}
