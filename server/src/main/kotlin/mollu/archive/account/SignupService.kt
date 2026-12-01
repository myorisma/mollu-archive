package mollu.archive.account

import mollu.archive.security.AuthClock
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.sql.SQLException

/**
 * Sign-up and agreeing to new terms (plan step 5, section 5 "가입"). Database work only: the
 * controller reads the pending login from the session and logs the member in afterwards.
 *
 * Transactions are explicit ([TransactionTemplate]), as in the base data import, so a test can
 * build one with other admin settings.
 */
@Service
class SignupService(
    private val users: UserAccountRepository,
    private val identities: UserIdentityRepository,
    private val settings: AppSettingsRepository,
    private val roles: MemberRoles,
    private val clock: AuthClock,
    transactionManager: PlatformTransactionManager,
) {
    private val transactions = TransactionTemplate(transactionManager)

    fun signupOpen(): Boolean = transactions.execute { currentSettings().signupOpen }

    /**
     * Finishes [pending]: a new member for [PendingReason.SIGNUP], the new terms for
     * [PendingReason.RECONSENT]. Returns the member with the role it has now.
     *
     * @throws AccountException with the reason it did not happen; nothing was written then.
     */
    fun complete(
        pending: PendingIdentity,
        termsVersion: Int,
        ageConfirmed: Boolean?,
        displayName: String?,
    ): UserAccount {
        // The screen showed an older version: it reads the state again and asks again.
        if (termsVersion != clock.termsVersion()) throw AccountException(AccountError.TERMS_VERSION_CHANGED)
        return when (pending.reason) {
            PendingReason.SIGNUP -> signUp(pending, termsVersion, ageConfirmed, displayName)
            PendingReason.RECONSENT -> reconsent(pending, termsVersion)
        }
    }

    private fun signUp(
        pending: PendingIdentity,
        termsVersion: Int,
        ageConfirmed: Boolean?,
        displayName: String?,
    ): UserAccount {
        if (ageConfirmed != true) throw AccountException(AccountError.AGE_NOT_CONFIRMED)
        val name = DisplayName.parse(displayName) ?: throw AccountException(AccountError.INVALID_DISPLAY_NAME)
        val admin = roles.isAdmin(pending.provider, pending.subject)
        try {
            return transactions.execute {
                // Read again: sign-up may have closed since the login. The admin may always sign up.
                if (!currentSettings().signupOpen && !admin) throw AccountException(AccountError.SIGNUP_CLOSED)
                // The usual case of a second sign-up. Two at the same moment both pass here, and
                // the unique constraint decides (below).
                if (identities.existsByProviderAndSubject(pending.provider, pending.subject)) {
                    throw AccountException(AccountError.ALREADY_REGISTERED)
                }
                val now = clock.now()
                val user = users.save(UserAccount(name, if (admin) Role.ADMIN else Role.MEMBER, now, termsVersion, now))
                // Flushed here, so a unique violation comes out of this call and not out of the commit.
                identities.saveAndFlush(UserIdentity(user.id!!, pending.provider, pending.subject, now))
                user
            }
        } catch (e: DataIntegrityViolationException) {
            // The driver's message names the constraint but not the row's values
            // (logServerErrorDetail: false in application.yml), so the subject is in no log.
            if (isUniqueViolation(e)) throw AccountException(AccountError.ALREADY_REGISTERED)
            throw e
        }
    }

    /**
     * The terms columns change, and the role follows the admin settings again, as at a member's login.
     * The display name and the age check are not asked again.
     */
    private fun reconsent(
        pending: PendingIdentity,
        termsVersion: Int,
    ): UserAccount =
        transactions.execute {
            val identity =
                identities.findByProviderAndSubject(pending.provider, pending.subject)
                    ?: throw AccountException(AccountError.NO_PENDING_IDENTITY)
            val user =
                users.findById(identity.userId).orElseThrow { AccountException(AccountError.NO_PENDING_IDENTITY) }
            user.termsVersion = termsVersion
            user.termsAgreedAt = clock.now()
            roles.reconcile(user)
            user
        }

    private fun currentSettings(): AppSettings = settings.findById(AppSettings.ID).orElseThrow()

    /**
     * A unique violation (SQLState 23505) of the sign-up's two inserts can only be
     * `user_identities_provider_subject_key`: both ids are `generated always`, and
     * `(user_id, provider)` holds a member made in the same transaction.
     *
     * The state is read and not the constraint's name: Hibernate takes the name out of the server's
     * message text, and a server that speaks another language (Korean, on the development machines)
     * words it so that the name is not found.
     */
    private fun isUniqueViolation(e: Throwable): Boolean =
        generateSequence(e) { it.cause }
            .filterIsInstance<SQLException>()
            .any { it.sqlState == UNIQUE_VIOLATION }

    private companion object {
        /** PostgreSQL's `unique_violation`. */
        const val UNIQUE_VIOLATION = "23505"
    }
}
