package mollu.archive.account

import mollu.archive.jooq.tables.references.USERS
import mollu.archive.jooq.tables.references.USER_ENTITIES
import mollu.archive.picture.CardPictures
import mollu.archive.security.AuthClock
import mollu.archive.security.SignInProviders
import org.jooq.DSLContext
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.time.Instant

/** What a link's round trip came to (spec 8, the `link` flag on `/me`). */
enum class LinkResult(
    val code: String,
) {
    /** Linked now, or exactly this provider account was linked already. */
    DONE("done"),

    /** The member has a different account of that provider (one per provider, spec 3.2). */
    ALREADY("already"),

    /** The provider account belongs to another member; accounts are not merged (spec 3.2). */
    TAKEN("taken"),

    /** Cancelled on the provider's page. */
    CANCELLED("cancelled"),

    /** Anything else, an expired intent included. */
    ERROR("error"),
}

/** A link's result and the role to put the member's login back with; null when the member is gone. */
data class LinkOutcome(
    val result: LinkResult,
    val role: Role?,
)

/**
 * The account settings of step 13 (spec 3.2, 6.6, 8): linking and unlinking a social account, and
 * leaving the service. The rules are the server's; the screen only shows them.
 */
@Service
class AccountSettings(
    private val users: UserAccountRepository,
    private val identities: UserIdentityRepository,
    private val providers: SignInProviders,
    private val roles: MemberRoles,
    private val dsl: DSLContext,
    private val pictures: CardPictures,
    private val clock: AuthClock,
    transactionManager: PlatformTransactionManager,
) {
    private val transactions = TransactionTemplate(transactionManager)

    /**
     * Checks that [memberId] may start linking [provider] (a `Provider` code from the path).
     *
     * @throws AccountException [AccountError.PROVIDER_OFF] for a provider that is not on (or no
     *   provider at all), [AccountError.PROVIDER_ALREADY_LINKED] when the member has it already,
     *   [AccountError.NOT_A_MEMBER] when the member is gone.
     */
    fun checkLinkStart(
        memberId: Long,
        provider: String,
    ): Provider {
        val chosen =
            Provider.fromCode(provider)?.takeIf { it in providers.enabled }
                ?: throw AccountException(AccountError.PROVIDER_OFF)
        transactions.execute {
            if (!users.existsById(memberId)) throw AccountException(AccountError.NOT_A_MEMBER)
            if (identities.findByUserIdOrderByCreatedAtAscIdAsc(memberId).any { it.provider == chosen }) {
                throw AccountException(AccountError.PROVIDER_ALREADY_LINKED)
            }
        }
        return chosen
    }

    /**
     * Attaches [subject] at [provider] to [memberId], the end of a link's round trip. Never signs
     * anyone in: the caller puts [memberId]'s login back with [LinkOutcome.role].
     */
    fun link(
        memberId: Long,
        provider: Provider,
        subject: String,
        now: Instant,
    ): LinkOutcome =
        try {
            transactions.execute { linkInTransaction(memberId, provider, subject, now) }!!
        } catch (_: DataIntegrityViolationException) {
            // Another request linked the same account or the same provider meanwhile (the two
            // unique keys of V4): decide again on what is there now.
            transactions.execute { linkInTransaction(memberId, provider, subject, now) }!!
        }

    private fun linkInTransaction(
        memberId: Long,
        provider: Provider,
        subject: String,
        now: Instant,
    ): LinkOutcome {
        val user = lockedMember(memberId) ?: return LinkOutcome(LinkResult.ERROR, null)
        val holder = identities.findByProviderAndSubject(provider, subject)
        val result =
            when {
                holder != null && holder.userId == memberId -> {
                    LinkResult.DONE
                }

                holder != null -> {
                    LinkResult.TAKEN
                }

                identities.findByUserIdOrderByCreatedAtAscIdAsc(memberId).any { it.provider == provider } -> {
                    LinkResult.ALREADY
                }

                else -> {
                    identities.saveAndFlush(UserIdentity(memberId, provider, subject, now))
                    LinkResult.DONE
                }
            }
        return LinkOutcome(result, user.role)
    }

    /** The member's stored role, or null when the member is gone. */
    fun roleOf(memberId: Long): Role? = transactions.execute { users.findById(memberId).orElse(null)?.role }

    /**
     * Unlinks the member's [provider] (a `Provider` code from the path).
     *
     * @throws AccountException [AccountError.IDENTITY_NOT_FOUND] when the member has no login of
     *   it, [AccountError.LAST_SOCIAL_ACCOUNT] for the last social login, [AccountError.NOT_A_MEMBER]
     *   when the member is gone.
     */
    fun unlink(
        memberId: Long,
        provider: String,
    ) {
        val chosen = Provider.fromCode(provider) ?: throw AccountException(AccountError.IDENTITY_NOT_FOUND)
        transactions.executeWithoutResult {
            // The member row's lock keeps two unlinks of the two last logins from both passing.
            lockedMember(memberId) ?: throw AccountException(AccountError.NOT_A_MEMBER)
            val linked = identities.findByUserIdOrderByCreatedAtAscIdAsc(memberId)
            val target =
                linked.firstOrNull { it.provider == chosen } ?: throw AccountException(AccountError.IDENTITY_NOT_FOUND)
            // Without it the next role check would make the member an ordinary one, and that login
            // alone would sign up a second admin account, even with sign-up closed.
            if (roles.isAdmin(target.provider, target.subject)) throw AccountException(AccountError.ADMIN_IDENTITY)
            // Passkeys do not count (spec 3.2): no email is stored, so a social login is the way back.
            if (linked.size <= 1) throw AccountException(AccountError.LAST_SOCIAL_ACCOUNT)
            identities.delete(target)
        }
    }

    /**
     * Leaves the service (spec 6.6): the member row goes, and with it, by the foreign keys, the
     * social logins, the member's tactics (their parties and likes; forks of them by others
     * lose only their source), and the member's own likes. The passkey tables have no
     * foreign key to the member, so their rows are deleted here. The sessions are the caller's.
     *
     * @throws AccountException [AccountError.ADMIN_CANNOT_WITHDRAW] for the admin,
     *   [AccountError.NOT_A_MEMBER] when the member is gone.
     */
    fun withdraw(memberId: Long) {
        transactions.executeWithoutResult {
            val user = lockedMember(memberId) ?: throw AccountException(AccountError.NOT_A_MEMBER)
            if (user.role == Role.ADMIN) throw AccountException(AccountError.ADMIN_CANNOT_WITHDRAW)
            delete(memberId)
        }
    }

    /**
     * Leaves at the re-consent step (spec 3.1, 8): the member of [provider]'s [subject], only while
     * they are still on old terms, so a pending login left in a session cannot delete one who
     * agreed since. The deletion is [withdraw]'s.
     *
     * @return the member's id, for the caller to end their sessions.
     * @throws AccountException [AccountError.NO_PENDING_RECONSENT] when no such member waits,
     *   [AccountError.ADMIN_CANNOT_WITHDRAW] for the admin, by the row or by the settings.
     */
    fun withdrawAtReconsent(
        provider: Provider,
        subject: String,
    ): Long =
        transactions.execute {
            val memberId =
                identities.findByProviderAndSubject(provider, subject)?.userId
                    ?: throw AccountException(AccountError.NO_PENDING_RECONSENT)
            val user = lockedMember(memberId)
            if (user == null || user.termsVersion >= clock.termsVersion()) {
                throw AccountException(AccountError.NO_PENDING_RECONSENT)
            }
            if (user.role == Role.ADMIN || roles.isAdmin(provider, subject)) {
                throw AccountException(AccountError.ADMIN_CANNOT_WITHDRAW)
            }
            delete(memberId)
            memberId
        }!!

    /** The deletion of [withdraw], in the caller's transaction, the member row locked. */
    private fun delete(memberId: Long) {
        // Every card picture the member owns is removed first; the delete empties the owner (spec 6.6).
        pictures.removeOfOwner(memberId)
        // The credentials go with their user entity (V23).
        dsl.deleteFrom(USER_ENTITIES).where(USER_ENTITIES.NAME.eq(memberId.toString())).execute()
        dsl.deleteFrom(USERS).where(USERS.ID.eq(memberId)).execute()
    }

    /** The member row, locked until the transaction ends; null when there is none. */
    private fun lockedMember(memberId: Long): UserAccount? {
        val locked =
            dsl
                .select(USERS.ID)
                .from(USERS)
                .where(USERS.ID.eq(memberId))
                .forUpdate()
                .fetchOne()
        return locked?.let { users.findById(memberId).orElse(null) }
    }
}
