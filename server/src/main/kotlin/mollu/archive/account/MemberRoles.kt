package mollu.archive.account

import mollu.archive.security.AdminIdentity
import mollu.archive.security.AuthProperties
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
import org.springframework.boot.context.event.ApplicationReadyEvent
import org.springframework.context.event.EventListener
import org.springframework.stereotype.Component
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate

/**
 * Who is the admin (spec 3.1; plan step 5, section 5 "역할 맞추기"): the member whose
 * `user_identities` hold the provider and subject of the settings ([AuthProperties.admin]), however
 * that member logged in this time. Everyone else is a member. Every login and sign-up sets
 * `users.role` from this, and so does the web app's start, for all members at once.
 *
 * A session keeps the role of its login. When the settings change, an open session has the old
 * role until the next login or its absolute limit.
 */
@Component
class MemberRoles(
    private val users: UserAccountRepository,
    private val identities: UserIdentityRepository,
    properties: AuthProperties,
    transactionManager: PlatformTransactionManager,
) {
    private val admin: AdminIdentity? = properties.adminIdentity
    private val transactions = TransactionTemplate(transactionManager)

    /** Whether this provider login is the admin's. */
    fun isAdmin(
        provider: Provider,
        subject: String,
    ): Boolean = admin == AdminIdentity(provider, subject)

    /**
     * Sets [user]'s role from the settings and returns it. [user] is a managed entity of the
     * caller's transaction, which writes the change.
     */
    fun reconcile(user: UserAccount): Role {
        val role =
            if (admin != null &&
                identities.existsByUserIdAndProviderAndSubject(user.id!!, admin.provider, admin.subject)
            ) {
                Role.ADMIN
            } else {
                Role.MEMBER
            }
        user.role = role
        return role
    }

    /** Every member's role from the settings, in one transaction. Returns how many changed. */
    fun reconcileAll(): Int =
        transactions.execute {
            if (admin == null) {
                users.setRoleOfAll(Role.MEMBER)
            } else {
                users.setRoleOfOthers(Role.MEMBER, admin.provider, admin.subject) +
                    users.setRoleOfHolders(Role.ADMIN, admin.provider, admin.subject)
            }
        }
}

/**
 * Sets every member's role when the web app has started: an admin taken out of the settings is a
 * member in the database from then on, without logging in again. Web app only: the base data
 * commands start the same application and have no business with accounts.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class MemberRoleSync(
    private val roles: MemberRoles,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    @EventListener(ApplicationReadyEvent::class)
    fun reconcileAll() {
        val changed = roles.reconcileAll()
        if (changed > 0) log.info("Member roles set from the admin settings: {} changed", changed)
    }
}
