package mollu.archive.account

import mollu.archive.security.AuthClock
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate

/** What a provider's login comes to (plan step 5, section 5 "로그인 뒤 처리기의 판단"). */
sealed interface ProviderLogin {
    /** A member on the current terms: logged in as [memberId] with [role]. */
    data class Member(
        val memberId: Long,
        val role: Role,
    ) : ProviderLogin

    /** Not logged in: the login waits in the session for sign-up or for agreeing again. */
    data class Pending(
        val reason: PendingReason,
    ) : ProviderLogin

    /** Someone new while sign-up is closed, and not the admin: nothing of the login is kept. */
    data object Closed : ProviderLogin
}

/**
 * The database part of a provider's login. The success handler (web app only) reads the
 * provider's answer and acts on the result in the session.
 */
@Service
class ProviderLogins(
    private val users: UserAccountRepository,
    private val identities: UserIdentityRepository,
    private val settings: AppSettingsRepository,
    private val roles: MemberRoles,
    private val clock: AuthClock,
    transactionManager: PlatformTransactionManager,
) {
    private val transactions = TransactionTemplate(transactionManager)

    /**
     * Decides about the login of [subject] at [provider]. A member on the current terms gets the
     * role that `ADMIN_PROVIDER` and `ADMIN_SUBJECT` give, written to `users.role` in the same
     * transaction.
     */
    fun decide(
        provider: Provider,
        subject: String,
    ): ProviderLogin =
        transactions.execute {
            val identity = identities.findByProviderAndSubject(provider, subject)
            if (identity != null) {
                val user = users.findById(identity.userId).orElseThrow()
                if (user.termsVersion < clock.termsVersion()) {
                    ProviderLogin.Pending(PendingReason.RECONSENT)
                } else {
                    ProviderLogin.Member(user.id!!, roles.reconcile(user))
                }
            } else if (settings.findById(AppSettings.ID).orElseThrow().signupOpen || roles.isAdmin(provider, subject)) {
                ProviderLogin.Pending(PendingReason.SIGNUP)
            } else {
                ProviderLogin.Closed
            }
        }
}
