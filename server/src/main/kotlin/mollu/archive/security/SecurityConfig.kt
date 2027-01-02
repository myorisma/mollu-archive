package mollu.archive.security

import jakarta.servlet.DispatcherType
import mollu.archive.account.UserAccountRepository
import org.jooq.DSLContext
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.security.config.ObjectPostProcessor
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
import org.springframework.security.config.annotation.web.invoke
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository
import org.springframework.security.web.SecurityFilterChain
import org.springframework.security.web.access.intercept.AuthorizationFilter
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler
import org.springframework.security.web.context.SecurityContextHolderFilter
import org.springframework.security.web.context.SecurityContextRepository
import org.springframework.security.web.csrf.CookieCsrfTokenRepository
import org.springframework.security.web.csrf.CsrfFilter
import org.springframework.security.web.savedrequest.NullRequestCache
import org.springframework.security.web.util.matcher.DispatcherTypeRequestMatcher
import org.springframework.security.web.webauthn.authentication.WebAuthnAuthenticationFilter
import org.springframework.session.jdbc.PostgreSqlJdbcIndexedSessionRepositoryCustomizer

/**
 * Who may call what (plan step 5, section 4).
 *
 * The API is an allow-list. A path under `/api` that is not listed is closed: 401 for a visitor,
 * 403 for a member. So a new API that nobody added here fails its own tests instead of being open.
 * Everything else (the screen's addresses, the build files, `robots.txt`) is open: the screen
 * holds no data, the API guards it. Every 401 and 403 of the filters is problem+json with a `code`
 * ([SecurityProblems]).
 *
 * Looking around never makes a session (spec 10, step 5, caution 5): there is no saved request
 * before a 401, and the CSRF token lives in a cookie, not in the session. Starting a sign-in does:
 * the provider start keeps its authorization request and return address there, and the passkey
 * start (`POST /webauthn/authenticate/options`) keeps its request options, whose one-time challenge
 * `POST /login/webauthn` must find again on the server. The framework's only store for them is the session.
 *
 * Google and Discord sign-in are each on when their client is set ([SignInProviders]); without
 * them the app starts with everything else. A provider's own login never reaches the session; the
 * success handler turns it into a member's login or a login that waits for sign-up
 * ([ProviderLoginSuccessHandler]), and sends the browser back to the page that opened the login
 * popup ([ReturnAddress]). Passkeys sign in and register at the framework's paths ([Passkeys]).
 *
 * A member session ends 14 days after its login however busy it is ([MemberSessionLimitFilter]).
 * The admin API is checked a second time by method security (`@PreAuthorize`).
 *
 * Web app only. The base data commands start the same application without a web server, and must
 * get neither the filters nor the session store. A bean that needs one of the beans here gets the
 * same condition.
 */
@Configuration(proxyBeanMethods = false)
@EnableWebSecurity
@EnableMethodSecurity
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class SecurityConfig {
    @Bean
    fun securityFilterChain(
        http: HttpSecurity,
        csrfTokens: CookieCsrfTokenRepository,
        logins: SecurityContextRepository,
        clock: AuthClock,
        auth: AuthProperties,
        loginSuccess: ProviderLoginSuccessHandler,
        loginFailure: ProviderLoginFailureHandler,
        providers: SignInProviders,
        passkeySuccess: PasskeyLoginSuccessHandler,
        passkeyFailure: PasskeyLoginFailureHandler,
        users: UserAccountRepository,
        dsl: DSLContext,
        limiter: RateLimiter,
    ): SecurityFilterChain {
        val registrations = providers.registrations
        http {
            // The first rule that matches wins.
            authorizeHttpRequests {
                // An error page answers a request that was already let through or turned away.
                // Checking it again would turn every error into a 401 or 403.
                authorize(DispatcherTypeRequestMatcher(DispatcherType.ERROR), permitAll)
                PUBLIC_READS.forEach { authorize(HttpMethod.GET, it, permitAll) }
                // Sign-up is for someone who is not a member yet. The controller checks that the
                // session holds a provider's identity that waits for it.
                authorize(HttpMethod.GET, "/api/v1/signup", permitAll)
                authorize(HttpMethod.POST, "/api/v1/signup", permitAll)
                // The popup's 취소 drops the waiting login (spec 14 item 70), with the CSRF token.
                authorize(HttpMethod.DELETE, "/api/v1/signup", permitAll)
                // Leaving at the re-consent step: the controller checks the pending login (spec 8).
                authorize(HttpMethod.DELETE, "/api/v1/signup/member", permitAll)
                // The palette's lists (plan step 8, section 3.3): gimmick names are public, like
                // the base data.
                authorize(HttpMethod.GET, "/api/v1/bosses/*/gimmicks", permitAll)
                authorize(HttpMethod.GET, "/api/v1/gimmicks/common", permitAll)
                // The boss page's 보스 스킬 (spec 11.1): public, like the base data.
                authorize(HttpMethod.GET, "/api/v1/bosses/*/skills", permitAll)
                // The boss page's 순위 보상 and 점수 보상 (spec 4.1): public, like the base data.
                authorize(HttpMethod.GET, "/api/v1/bosses/*/rewards", permitAll)
                // The 제약해제결전 and 종합전술시험 boss pages (design standard 88.15): public, as the bosses.
                authorize(HttpMethod.GET, "/api/v1/multi-floor-raids/*", permitAll)
                authorize(HttpMethod.GET, "/api/v1/drills/*", permitAll)
                // One student (Step 12 plan 3.1): public, like the list.
                authorize(HttpMethod.GET, "/api/v1/students/*", permitAll)
                // The reverse lookup by student (spec 8, Step 12): public tactics only, for everyone.
                authorize(HttpMethod.GET, "/api/v1/stats/students/*", permitAll)
                // 함께 쓰는 학생 (Step 12 plan A6.3): the same tactics, for everyone.
                authorize(HttpMethod.GET, "/api/v1/stats/students/*/partners", permitAll)
                // Japan ranking statistics (japan ranking stats plan 8): public and read only.
                authorize(HttpMethod.GET, "/api/v1/ranking-stats/seasons", permitAll)
                authorize(HttpMethod.GET, "/api/v1/ranking-stats/seasons/*", permitAll)
                authorize(HttpMethod.GET, "/api/v1/ranking-stats/seasons/*/compositions", permitAll)
                authorize(HttpMethod.GET, "/api/v1/ranking-stats/seasons/*/students", permitAll)
                authorize(HttpMethod.GET, "/api/v1/ranking-stats/seasons/*/armors/*", permitAll)
                authorize(HttpMethod.GET, "/api/v1/ranking-stats/seasons/*/clears", permitAll)
                authorize(HttpMethod.GET, "/api/v1/ranking-stats/students/*", permitAll)
                // One event of the 이벤트 스토리 (spec 8, S-events): public, like the list.
                authorize(HttpMethod.GET, "/api/v1/events/*", permitAll)
                // One stage's details (spec 7 "Stage details"): public, like the event.
                authorize(HttpMethod.GET, "/api/v1/events/*/stages/*", permitAll)
                authorize(HttpMethod.GET, "/api/v1/me", hasRole(MEMBER))
                // The member's own tactics (plan step 8, section 3.2).
                authorize(HttpMethod.GET, "/api/v1/me/tactics", hasRole(MEMBER))
                authorize(HttpMethod.PATCH, "/api/v1/me", hasRole(MEMBER))
                // Leaving the service, and linking and unlinking a social login (spec 8, step 13).
                authorize(HttpMethod.DELETE, "/api/v1/me", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/me/display-name-reset", hasRole(MEMBER))
                // The game profiles and 프로필 공개 (plan 2026-12-22 5.1, 14).
                authorize(HttpMethod.PUT, "/api/v1/me/game-profiles/*", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/me/game-profiles/*/*", hasRole(MEMBER))
                authorize(HttpMethod.PUT, "/api/v1/me/profile-public", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/me/profile-public", hasRole(MEMBER))
                authorize(HttpMethod.POST, "/api/v1/me/identities/*/link", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/me/identities/*", hasRole(MEMBER))
                // The member's passkeys (spec 8): the list, renaming one and deleting one.
                authorize(HttpMethod.GET, "/api/v1/me/passkeys", hasRole(MEMBER))
                authorize(HttpMethod.PATCH, "/api/v1/me/passkeys/*", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/me/passkeys/*", hasRole(MEMBER))
                // 내 모집 기록 (spec 8, Step 11i): the member's own records.
                authorize(HttpMethod.GET, "/api/v1/me/recruitment", hasRole(MEMBER))
                authorize(HttpMethod.GET, "/api/v1/me/recruitment/banners", hasRole(MEMBER))
                authorize(HttpMethod.GET, "/api/v1/me/recruitment/records/*", hasRole(MEMBER))
                authorize(HttpMethod.PUT, "/api/v1/me/recruitment/records/*", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/me/recruitment/records/*", hasRole(MEMBER))
                authorize(HttpMethod.PUT, "/api/v1/me/recruitment/settings", hasRole(MEMBER))
                authorize(HttpMethod.PUT, "/api/v1/me/recruitment/periods/*/exchanges", hasRole(MEMBER))
                authorize(HttpMethod.PUT, "/api/v1/me/recruitment/periods/*/split", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/me/recruitment/periods/*/split", hasRole(MEMBER))
                // 내 학생 (spec 8, Step 11l): the member's own students.
                authorize(HttpMethod.GET, "/api/v1/me/students", hasRole(MEMBER))
                authorize(HttpMethod.PUT, "/api/v1/me/students", hasRole(MEMBER))
                authorize(HttpMethod.POST, "/api/v1/me/students/add", hasRole(MEMBER))
                authorize(HttpMethod.POST, "/api/v1/me/students/remove", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/me/students/*", hasRole(MEMBER))
                // Tactics (plan step 6, section 7). Reading one is open: the service applies the
                // read rule. The author check of the writes is the service's too.
                // The public list (plan step 11, section 4): public, not hidden tactics only. Its
                // liked filter (`liked=true`, spec 8) is a member's: the controller answers
                // a visitor 401 itself.
                authorize(HttpMethod.GET, "/api/v1/tactics", permitAll)
                authorize(HttpMethod.GET, "/api/v1/tactics/*/edit", hasRole(MEMBER))
                authorize(HttpMethod.GET, "/api/v1/tactics/*", permitAll)
                authorize(HttpMethod.POST, "/api/v1/tactics", hasRole(MEMBER))
                authorize(HttpMethod.PUT, "/api/v1/tactics/*", hasRole(MEMBER))
                authorize(HttpMethod.PUT, "/api/v1/tactics/*/draft", hasRole(MEMBER))
                // The editor's 버리기 clears the draft (spec 8, 2026-12-06).
                authorize(HttpMethod.DELETE, "/api/v1/tactics/*/draft", hasRole(MEMBER))
                // The author changes who may read it (plan step 11, section 3).
                authorize(HttpMethod.PATCH, "/api/v1/tactics/*/visibility", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/tactics/*", hasRole(MEMBER))
                // Fork and like (plan step 11, section 6): members, on a tactic they may read (the
                // service's check). The bookmark paths are gone with bookmarks (spec 14 item 74).
                authorize(HttpMethod.POST, "/api/v1/tactics/*/fork", hasRole(MEMBER))
                authorize(HttpMethod.PUT, "/api/v1/tactics/*/like", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/tactics/*/like", hasRole(MEMBER))
                // A card picture (Step 14b, card pictures plan 4): the author check is the service's.
                authorize(HttpMethod.POST, "/api/v1/tactics/*/pictures", hasRole(MEMBER))
                // 제안/문의 (spec 8, Step 11k): a member sends one and reads their own.
                authorize(HttpMethod.POST, "/api/v1/inquiries", hasRole(MEMBER))
                authorize(HttpMethod.GET, "/api/v1/me/inquiries", hasRole(MEMBER))
                // 쿠폰 (spec 8, design standard 89): the open coupons and gifts for everyone, a member's own marks.
                authorize(HttpMethod.GET, "/api/v1/coupons", permitAll)
                authorize(HttpMethod.GET, "/api/v1/login-gifts", permitAll)
                authorize(HttpMethod.PUT, "/api/v1/me/coupons/*", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/api/v1/me/coupons/*", hasRole(MEMBER))
                authorize("/api/v1/admin/**", hasRole(ADMIN))
                authorize("/api/**", denyAll)
                // springdoc closes the document in production (404).
                authorize("/v3/api-docs", permitAll)
                authorize("/v3/api-docs/**", permitAll)
                // The framework's login start and the provider's callback.
                authorize("/oauth2/**", permitAll)
                authorize("/login/oauth2/**", permitAll)
                // Passkeys at the framework's paths (spec 8). Sign-in starts anonymous; registering
                // and deleting one is a member's. Nothing else under /webauthn is open.
                authorize(HttpMethod.POST, "/webauthn/authenticate/options", permitAll)
                authorize(HttpMethod.POST, "/login/webauthn", permitAll)
                authorize(HttpMethod.POST, "/webauthn/register/options", hasRole(MEMBER))
                authorize(HttpMethod.POST, "/webauthn/register", hasRole(MEMBER))
                authorize(HttpMethod.DELETE, "/webauthn/register/*", hasRole(MEMBER))
                authorize("/webauthn/**", denyAll)
                authorize(anyRequest, permitAll)
            }
            exceptionHandling {
                authenticationEntryPoint = ProblemAuthenticationEntryPoint()
                accessDeniedHandler = ProblemAccessDeniedHandler()
            }
            // By default a 401 first stores the request in a new session, for every visitor.
            requestCache { requestCache = NullRequestCache() }
            securityContext { securityContextRepository = logins }
            // A provider's login gets a new session, with the old one's attributes, and the old one
            // is deleted at once. The default changes the id instead, which a late save of the
            // same session by another request undoes (MemberLogin.renewSession).
            sessionManagement { sessionFixation { migrateSession() } }
            // POST only, with the CSRF token. It deletes the session and the token cookie.
            logout { logoutSuccessHandler = HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT) }
            if (registrations.isNotEmpty()) {
                // GET /oauth2/authorization/{google|discord}?return=/path starts the login; the
                // provider comes back to /login/oauth2/code/{google|discord}. The framework checks
                // the state, with PKCE, and Google's ID token (signature, iss, aud, exp, nonce);
                // the handlers do the rest, and send the browser back to the return address.
                val clients = InMemoryClientRegistrationRepository(registrations)
                oauth2Login {
                    clientRegistrationRepository = clients
                    authorizationEndpoint {
                        authorizationRequestResolver = ReturnAddressAuthorizationRequestResolver(clients)
                    }
                    // The access token is not kept anywhere.
                    authorizedClientRepository = NoAuthorizedClients
                    // There is no login page since the login popup (spec 7): home. The framework's
                    // own login and logout pages stay away for two reasons, each enough by itself
                    // (spring-security-config 7.2.0): with a login page of its own, oauth2Login does
                    // not turn the generated login page on; and DefaultLoginPageConfigurer adds the
                    // generated login and logout pages only when no entry point is set, and the
                    // global one above is. The flow test checks the outcome (`/login` and `/logout`
                    // are the screen's), so it fails only when both reasons are gone. The global
                    // entry point also answers the API with 401 instead of a redirect to a provider.
                    loginPage = ReturnAddress.HOME
                    userInfoEndpoint {
                        oidcUserService = GoogleSignIn.idTokenOnly()
                        userService = DiscordSignIn.idOnly()
                    }
                    authenticationSuccessHandler = loginSuccess
                    authenticationFailureHandler = loginFailure
                }
            }
            // The start of a provider that is off goes back with ?login=error.
            addFilterBefore<SecurityContextHolderFilter>(
                DisabledProviderStartFilter(registrations.map { it.registrationId }.toSet()),
            )
            // Before the login is loaded: a member session past its absolute limit is deleted
            // first, and the request goes on as a visitor's.
            addFilterBefore<SecurityContextHolderFilter>(MemberSessionLimitFilter(clock, auth.memberSessionTimeout))
            // After the CSRF check, with the login loaded: the write request limits (spec 11.4).
            addFilterAfter<CsrfFilter>(RateLimitFilter(limiter))
        }
        // CSRF stays on, in the form Spring Security 7 has for a single-page app: the token in the
        // cookie XSRF-TOKEN, which the screen reads, and back in the header X-XSRF-TOKEN. This one
        // part is Java configuration: the Kotlin DSL's csrf { } has no spa(), and spa()'s request
        // handler is package-private. Our repository comes after spa(), so it is the one used.
        http.csrf { it.spa().csrfTokenRepository(csrfTokens) }
        // Passkeys (Passkeys.kt). Java configuration too: the Kotlin DSL's webAuthn { } cannot
        // reach the sign-in filter, whose login must stay out of the session and whose end is ours.
        // The relying party is the bean of PasskeyConfiguration; the user details are shared here,
        // not a bean.
        http.setSharedObject(UserDetailsService::class.java, PasskeyConfiguration.memberDetails(users))
        http.webAuthn { webAuthn ->
            webAuthn
                .rpId(auth.passkey.rpId)
                .rpName(auth.passkey.rpName)
                .allowedOrigins(auth.passkey.allowedOrigins)
                .disableDefaultRegistrationPage(true)
                .withObjectPostProcessor(
                    object : ObjectPostProcessor<WebAuthnAuthenticationFilter> {
                        override fun <O : WebAuthnAuthenticationFilter> postProcess(filter: O): O {
                            filter.setSecurityContextRepository(logins)
                            filter.setAuthenticationSuccessHandler(passkeySuccess)
                            filter.setAuthenticationFailureHandler(passkeyFailure)
                            return filter
                        }
                    },
                )
        }
        // The passkey's name, before the registration stores it (PasskeyLabelFilter). The framework
        // adds its registration filter after the rules as well, but while the chain is built, so
        // this one, added first, runs first: after the member check, before the registration.
        http.addFilterAfter(PasskeyLabelFilter(), AuthorizationFilter::class.java)
        // 쓰기 정지 (spec 11.4): after the rules too, so only a member's checked writes are looked up.
        // The request limits (after CsrfFilter) run before it: a suspended member's refused writes still
        // count, so repeating them is limited before each one costs this filter's lookup.
        http.addFilterAfter(WriteSuspensionFilter(dsl), AuthorizationFilter::class.java)
        return http.build()
    }

    /**
     * The CSRF token cookie, readable by the screen's JavaScript, SameSite=Lax. Secure follows the
     * request (https behind Caddy in production). A bean, so that sign-up can drop the token with
     * the same object after it changes the session (a new token for the new login).
     */
    @Bean
    fun csrfTokenRepository(): CookieCsrfTokenRepository =
        CookieCsrfTokenRepository.withHttpOnlyFalse().apply {
            setCookieCustomizer { it.sameSite("Lax") }
        }

    /** Shared by the filter chain and the code that logs a member in. */
    @Bean
    fun securityContextRepository(): SecurityContextRepository = MemberSessionContextRepository()

    /**
     * Spring Session writes a session attribute with a plain insert. Two requests of one session
     * at the same time (the screen sends several) can both insert the same attribute, and one
     * fails on the primary key. This makes it `insert ... on conflict do update`. Boot does not add
     * it by itself.
     */
    @Bean
    fun postgreSqlSessionQueries(): PostgreSqlJdbcIndexedSessionRepositoryCustomizer =
        PostgreSqlJdbcIndexedSessionRepositoryCustomizer()

    companion object {
        /** Spring authority names are `ROLE_` plus these. An admin has both. */
        const val MEMBER = "MEMBER"
        const val ADMIN = "ADMIN"

        /** The base data and the health check: anyone may read them. */
        val PUBLIC_READS =
            listOf(
                "/api/v1/health",
                "/api/v1/students",
                "/api/v1/bosses",
                "/api/v1/multi-floor-raids",
                "/api/v1/drills",
                "/api/v1/seasons",
                "/api/v1/icons",
                // The 미래시 (spec 8): everyone sees it, signed in or not.
                "/api/v1/forecast",
                // The home's birthdays and update notes (spec 8): everyone, as the 미래시.
                "/api/v1/home",
                // The 이벤트 스토리 (spec 8, S-events): everyone, as the 미래시.
                "/api/v1/events",
                // The 메인 스토리 page (spec 8): everyone, as the 이벤트 스토리.
                "/api/v1/stories/main",
            )
    }
}
