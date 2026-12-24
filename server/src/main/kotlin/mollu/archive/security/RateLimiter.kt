package mollu.archive.security

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.http.server.PathContainer
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import org.springframework.web.util.pattern.PathPattern
import org.springframework.web.util.pattern.PathPatternParser
import java.time.Duration
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap

/**
 * The limits on write requests (spec 11.4; gates plan 2026-12-15 §4). [scale] multiplies every
 * limit: 1 in production, more for the tests and the e2e run, which sign up many members from one
 * address.
 */
@ConfigurationProperties("mollu.rate-limit")
data class RateLimitProperties(
    val scale: Int = 1,
) {
    init {
        // Only widens the limits: 0 or less would refuse every counted request.
        require(scale >= 1) { "mollu.rate-limit.scale must be 1 or more" }
    }
}

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(RateLimitProperties::class)
class RateLimitConfiguration

/**
 * Counts requests per rule and key in fixed windows, in memory only (one instance, spec 9.3): a
 * window starts with a key's first request and the count starts again when it is over. A restart
 * forgets the counts. The keys are member numbers and IP addresses; an IP is held only until its
 * windows are over, never logged or stored (spec 11.3).
 */
@Component
class RateLimiter(
    private val clock: AuthClock,
    properties: RateLimitProperties,
) {
    /** What a request is counted under. */
    enum class Key { IP, MEMBER }

    class Rule(
        val name: String,
        val key: Key,
        val limit: Int,
        val window: Duration,
        private val methods: Set<HttpMethod>,
        patterns: List<String>,
    ) {
        private val paths: List<PathPattern> = patterns.map(PathPatternParser.defaultInstance::parse)

        fun matches(
            method: HttpMethod,
            path: PathContainer,
        ): Boolean = method in methods && paths.any { it.matches(path) }
    }

    private class Window(
        val end: Instant,
        var count: Int,
    )

    private val windows = ConcurrentHashMap<String, Window>()

    @Volatile
    private var sweptAt: Instant = Instant.MIN
    private val rules =
        RULES.map {
            Rule(
                it.name,
                it.key,
                it.limit * properties.scale,
                it.window,
                it.methods,
                it.patterns,
            )
        }

    /**
     * Counts a request under every rule it matches; the first rule over its limit refuses it, with
     * the seconds until that rule's window is over. A member's request is never counted per IP, a
     * visitor's never per member.
     */
    fun take(
        method: HttpMethod,
        path: String,
        memberId: Long?,
        ip: String,
    ): Long? {
        val now = clock.now()
        sweep(now)
        val at = PathContainer.parsePath(path)
        for (rule in rules) {
            if (!rule.matches(method, at)) continue
            val key =
                when (rule.key) {
                    Key.IP -> if (memberId == null) ip else continue
                    Key.MEMBER -> memberId?.toString() ?: continue
                }
            var refused: Long? = null
            windows.compute("${rule.name}|$key") { _, old ->
                val window = if (old == null || !now.isBefore(old.end)) Window(now.plus(rule.window), 0) else old
                if (window.count >= rule.limit) {
                    val left = Duration.between(now, window.end)
                    refused = maxOf(1, left.seconds + if (left.nano > 0) 1 else 0)
                } else {
                    window.count += 1
                }
                window
            }
            if (refused != null) return refused
        }
        return null
    }

    /** Once a minute, drops the windows that are over, so the map holds only live keys. */
    private fun sweep(now: Instant) {
        if (now.isBefore(sweptAt.plusSeconds(60))) return
        sweptAt = now
        windows.values.removeIf { !now.isBefore(it.end) }
    }

    /** For tests. */
    fun clear() = windows.clear()

    private class RuleSpec(
        val name: String,
        val key: Key,
        val limit: Int,
        val window: Duration,
        val methods: Set<HttpMethod>,
        val patterns: List<String>,
    )

    companion object {
        /** The problem `code` of a refused request. */
        const val TOO_MANY_REQUESTS = "tooManyRequests"

        private val WRITES = setOf(HttpMethod.POST, HttpMethod.PUT, HttpMethod.PATCH, HttpMethod.DELETE)

        // Gates plan §4. The login start makes a session row each time (spec 11.4); the autosave
        // sends at most 6 drafts a minute per tab (web/src/tactic/editor/autosave.ts). The per-IP
        // rules leave room for a carrier's shared address (CGNAT) and for refused sign-ups, which
        // count too (main, 2026-12-15).
        private val RULES =
            listOf(
                RuleSpec(
                    "login",
                    Key.IP,
                    60,
                    Duration.ofMinutes(10),
                    setOf(HttpMethod.GET, HttpMethod.POST),
                    listOf("/oauth2/authorization/**", "/webauthn/authenticate/options", "/login/webauthn"),
                ),
                RuleSpec("signup", Key.IP, 20, Duration.ofHours(1), setOf(HttpMethod.POST), listOf("/api/v1/signup")),
                // Leaving at the re-consent step is made without a member login, so per IP too.
                RuleSpec(
                    "leave",
                    Key.IP,
                    20,
                    Duration.ofHours(1),
                    setOf(HttpMethod.DELETE),
                    listOf("/api/v1/signup/member"),
                ),
                RuleSpec(
                    "writes",
                    Key.MEMBER,
                    120,
                    Duration.ofMinutes(1),
                    WRITES,
                    listOf("/api/v1/**", "/webauthn/register/**"),
                ),
                RuleSpec(
                    "creates",
                    Key.MEMBER,
                    60,
                    Duration.ofHours(1),
                    setOf(HttpMethod.POST),
                    listOf("/api/v1/tactics", "/api/v1/tactics/*/fork"),
                ),
                // 내 학생 (my students plan 4): the table batches its rows into one PUT and an import is one.
                RuleSpec(
                    "my-students",
                    Key.MEMBER,
                    600,
                    Duration.ofHours(1),
                    setOf(HttpMethod.PUT, HttpMethod.POST),
                    listOf("/api/v1/me/students", "/api/v1/me/students/add", "/api/v1/me/students/remove"),
                ),
                RuleSpec(
                    "inquiries",
                    Key.MEMBER,
                    10,
                    Duration.ofDays(1),
                    setOf(HttpMethod.POST),
                    listOf("/api/v1/inquiries"),
                ),
            )
    }
}

/**
 * Turns a request over a limit away with 429 problem+json `tooManyRequests` and `Retry-After`. It
 * sits after the CSRF check (SecurityConfig), where the login is loaded, so a member is counted as a
 * member, and a write without the token is never counted. An admin is not counted.
 */
class RateLimitFilter(
    private val limiter: RateLimiter,
) : OncePerRequestFilter() {
    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        val authentication = SecurityContextHolder.getContextHolderStrategy().context.authentication
        val roles =
            authentication
                ?.takeIf { it.isAuthenticated }
                ?.authorities
                ?.map { it.authority }
                .orEmpty()
        if ("ROLE_${SecurityConfig.ADMIN}" in roles) return filterChain.doFilter(request, response)
        val memberId = if ("ROLE_${SecurityConfig.MEMBER}" in roles) authentication?.name?.toLongOrNull() else null
        val path = request.requestURI.removePrefix(request.contextPath)
        val retryAfter = limiter.take(HttpMethod.valueOf(request.method), path, memberId, request.remoteAddr)
        if (retryAfter == null) return filterChain.doFilter(request, response)
        response.setHeader("Retry-After", retryAfter.toString())
        SecurityProblems.write(
            response,
            HttpStatus.TOO_MANY_REQUESTS,
            RateLimiter.TOO_MANY_REQUESTS,
            "Too many requests.",
        )
    }
}
