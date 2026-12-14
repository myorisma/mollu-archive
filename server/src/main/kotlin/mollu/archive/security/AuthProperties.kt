package mollu.archive.security

import mollu.archive.account.Provider
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Configuration
import java.time.Duration

/**
 * Settings of the accounts, `mollu.auth.*` (plan step 5, section 8). A wrong value stops the
 * application (web app or command) from starting. Messages name the keys only, never a value: the
 * admin's subject and the Google secret are not for the logs.
 */
@ConfigurationProperties("mollu.auth")
data class AuthProperties(
    /**
     * Production (application-prod.yml): the Google client and the admin must be set, and no
     * test-only address may be. Elsewhere a missing Google client only leaves Google sign-in out.
     */
    val required: Boolean = false,
    /**
     * The terms of use and the privacy policy, one number. Raise it with the texts: members on an
     * older version agree again before they are logged in.
     */
    val termsVersion: Int = 1,
    /**
     * A member's session (decision 2): its idle limit and, counted from the login
     * (`mollu.auth.loginAt`), its absolute limit.
     */
    val memberSessionTimeout: Duration = Duration.ofDays(14),
    /** How long a provider's login waits in the session for sign-up or agreeing again. */
    val pendingTimeout: Duration = Duration.ofMinutes(30),
    /** The Google client, from `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. */
    val google: Google = Google(),
    /**
     * The Discord client, from `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`. Optional everywhere,
     * production too: without it Discord sign-in is off and `GET /signup` leaves it out of
     * `providers`.
     */
    val discord: Discord = Discord(),
    /** Passkeys (spec 3.2, 9.1): the relying party the browser checks. */
    val passkey: Passkey = Passkey(),
    /** The admin's login (spec 3.1), from `ADMIN_PROVIDER` and `ADMIN_SUBJECT`. Both or neither. */
    val admin: Admin = Admin(),
) {
    data class Google(
        val clientId: String = "",
        val clientSecret: String = "",
        /**
         * Tests only: the addresses of a fake provider in place of Google's. Production refuses to
         * start when one of them is set, so a leftover variable cannot let a key of our own sign
         * the admin's ID token.
         */
        val authorizationUri: String? = null,
        val tokenUri: String? = null,
        val jwkSetUri: String? = null,
        val userInfoUri: String? = null,
    ) {
        /** Google sign-in is on only with both values. */
        val enabled: Boolean
            get() = clientId.isNotBlank() && clientSecret.isNotBlank()

        /** The keys of the test-only addresses that are set, whatever their value. */
        val testOnlyKeys: List<String>
            get() =
                listOfNotNull(
                    authorizationUri?.let { "$PREFIX.authorization-uri" },
                    tokenUri?.let { "$PREFIX.token-uri" },
                    jwkSetUri?.let { "$PREFIX.jwk-set-uri" },
                    userInfoUri?.let { "$PREFIX.user-info-uri" },
                )

        // The secret stays out of logs and error messages.
        override fun toString(): String =
            "Google(clientId=${if (clientId.isBlank()) "" else "(set)"}, " +
                "clientSecret=${if (clientSecret.isBlank()) "" else "(set)"}, testOnlyKeys=$testOnlyKeys)"

        companion object {
            const val PREFIX = "mollu.auth.google"
        }
    }

    data class Discord(
        val clientId: String = "",
        val clientSecret: String = "",
        /** Tests only, as for Google: a fake provider's addresses. Production refuses them. */
        val authorizationUri: String? = null,
        val tokenUri: String? = null,
        val userInfoUri: String? = null,
    ) {
        /** Discord sign-in is on only with both values. */
        val enabled: Boolean
            get() = clientId.isNotBlank() && clientSecret.isNotBlank()

        /** The keys of the test-only addresses that are set, whatever their value. */
        val testOnlyKeys: List<String>
            get() =
                listOfNotNull(
                    authorizationUri?.let { "$PREFIX.authorization-uri" },
                    tokenUri?.let { "$PREFIX.token-uri" },
                    userInfoUri?.let { "$PREFIX.user-info-uri" },
                )

        // The secret stays out of logs and error messages.
        override fun toString(): String =
            "Discord(clientId=${if (clientId.isBlank()) "" else "(set)"}, " +
                "clientSecret=${if (clientSecret.isBlank()) "" else "(set)"}, testOnlyKeys=$testOnlyKeys)"

        companion object {
            const val PREFIX = "mollu.auth.discord"
        }
    }

    /**
     * The passkey relying party. A passkey is bound to [rpId]: change it and every passkey
     * registered until then stops working (spec 12). [allowedOrigins] are the exact origins the
     * browser may sign from (scheme, host and port). [allowOwnOrigin] adds the server's own
     * `http://localhost:<port>` once it has bound its port: for the e2e JAR, whose port the system
     * picks at start. Never in production.
     */
    data class Passkey(
        val rpId: String = "localhost",
        val rpName: String = "몰루 아카이브",
        val allowedOrigins: Set<String> = setOf("http://localhost:8080", "http://localhost:5173"),
        val allowOwnOrigin: Boolean = false,
    )

    data class Admin(
        val provider: String = "",
        val subject: String = "",
    ) {
        // The subject stays out of logs and error messages.
        override fun toString(): String = "Admin(provider=$provider, subject=${if (subject.isBlank()) "" else "(set)"})"
    }

    /** The admin's login, or null when none is set. */
    val adminIdentity: AdminIdentity?

    init {
        require(termsVersion >= 1) { "mollu.auth.terms-version must be 1 or more" }
        require(memberSessionTimeout.isPositive) { "mollu.auth.member-session-timeout must be positive" }
        require(pendingTimeout.isPositive) { "mollu.auth.pending-timeout must be positive" }
        require(passkey.rpId.isNotBlank() && passkey.rpName.isNotBlank() && passkey.allowedOrigins.isNotEmpty()) {
            "mollu.auth.passkey.rp-id, rp-name and allowed-origins must be set"
        }

        val provider = admin.provider.trim()
        val subject = admin.subject.trim()
        require(provider.isEmpty() == subject.isEmpty()) {
            "Set both mollu.auth.admin.provider (ADMIN_PROVIDER) and mollu.auth.admin.subject (ADMIN_SUBJECT), " +
                "or neither"
        }
        adminIdentity =
            if (provider.isEmpty()) {
                null
            } else {
                // Only Google signs in for now (step 5).
                require(provider == Provider.GOOGLE.code) {
                    "mollu.auth.admin.provider (ADMIN_PROVIDER) must be ${Provider.GOOGLE.code}"
                }
                AdminIdentity(Provider.GOOGLE, subject)
            }

        if (required) {
            val missing =
                buildList {
                    if (google.clientId.isBlank()) add("${Google.PREFIX}.client-id (GOOGLE_CLIENT_ID)")
                    if (google.clientSecret.isBlank()) add("${Google.PREFIX}.client-secret (GOOGLE_CLIENT_SECRET)")
                    if (adminIdentity == null) {
                        add("mollu.auth.admin.provider (ADMIN_PROVIDER)")
                        add("mollu.auth.admin.subject (ADMIN_SUBJECT)")
                    }
                    // A passkey registered on the wrong relying party never works again (spec 12).
                    if (passkey.rpId == "localhost" ||
                        passkey.allowOwnOrigin ||
                        passkey.allowedOrigins.any { !it.startsWith("https://") }
                    ) {
                        add("mollu.auth.passkey.rp-id and allowed-origins (the production domain, https)")
                    }
                }
            val testOnly = google.testOnlyKeys + discord.testOnlyKeys
            require(missing.isEmpty() && testOnly.isEmpty()) {
                buildString {
                    append("mollu.auth.required is on (production)")
                    if (missing.isNotEmpty()) append("; set ").append(missing.joinToString())
                    if (testOnly.isNotEmpty()) append("; remove the test-only ").append(testOnly.joinToString())
                }
            }
        }
    }
}

/** A provider and the subject it gives one person. */
data class AdminIdentity(
    val provider: Provider,
    val subject: String,
) {
    // The subject stays out of logs and error messages.
    override fun toString(): String = "AdminIdentity(provider=${provider.code})"
}

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(AuthProperties::class)
class AuthConfiguration
