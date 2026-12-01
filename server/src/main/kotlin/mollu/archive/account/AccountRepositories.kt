package mollu.archive.account

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param

interface UserAccountRepository : JpaRepository<UserAccount, Long> {
    /** [role] for every member that holds the identity. Returns how many rows changed. */
    @Modifying
    @Query(
        "update UserAccount u set u.role = :role where u.role <> :role and u.id in " +
            "(select i.userId from UserIdentity i where i.provider = :provider and i.subject = :subject)",
    )
    fun setRoleOfHolders(
        @Param("role") role: Role,
        @Param("provider") provider: Provider,
        @Param("subject") subject: String,
    ): Int

    /** [role] for every member that does not hold the identity. Returns how many rows changed. */
    @Modifying
    @Query(
        "update UserAccount u set u.role = :role where u.role <> :role and u.id not in " +
            "(select i.userId from UserIdentity i where i.provider = :provider and i.subject = :subject)",
    )
    fun setRoleOfOthers(
        @Param("role") role: Role,
        @Param("provider") provider: Provider,
        @Param("subject") subject: String,
    ): Int

    /** [role] for every member. Returns how many rows changed. */
    @Modifying
    @Query("update UserAccount u set u.role = :role where u.role <> :role")
    fun setRoleOfAll(
        @Param("role") role: Role,
    ): Int
}

interface UserIdentityRepository : JpaRepository<UserIdentity, Long> {
    fun existsByProviderAndSubject(
        provider: Provider,
        subject: String,
    ): Boolean

    fun findByProviderAndSubject(
        provider: Provider,
        subject: String,
    ): UserIdentity?

    fun existsByUserIdAndProviderAndSubject(
        userId: Long,
        provider: Provider,
        subject: String,
    ): Boolean

    fun findByUserIdOrderByCreatedAtAscIdAsc(userId: Long): List<UserIdentity>
}

interface AppSettingsRepository : JpaRepository<AppSettings, Short>
