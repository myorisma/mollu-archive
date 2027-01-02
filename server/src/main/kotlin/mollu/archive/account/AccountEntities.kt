package mollu.archive.account

import jakarta.persistence.Column
import jakarta.persistence.Convert
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.hibernate.annotations.DynamicUpdate
import java.time.Instant

// The account tables of V4 (plan step 5, section 3). The project's first JPA entities: spec 9.1
// keeps accounts in JPA and the lists and statistics in jOOQ. Hibernate only checks them against
// the schema Flyway made (ddl-auto: validate). The session tables have no entities: only Spring
// Session writes there.

/**
 * A member, table `users`. Not `User`, which Spring Security has already. Updates write only the
 * changed columns, so a `PATCH /me` that loaded the row before an admin's 닉네임 초기화 or 쓰기 정지
 * (jOOQ updates) does not write the old values back.
 */
@DynamicUpdate
@Entity
@Table(name = "users")
class UserAccount(
    /** As [DisplayName.parse] left it. Never with the screen's " 선생님". */
    @Column(name = "display_name", nullable = false, length = DisplayName.COLUMN_LENGTH)
    var displayName: String,
    /** Follows the admin settings at every login and at start-up ([MemberRoles]). */
    @Convert(converter = RoleConverter::class)
    @Column(name = "role", nullable = false, length = 16)
    var role: Role,
    /** The sign-up, and so also the time the member confirmed being 14 or older. */
    @Column(name = "created_at", nullable = false, updatable = false)
    var createdAt: Instant,
    /** The terms of use and the privacy policy, one number (`mollu.auth.terms-version`). */
    @Column(name = "terms_version", nullable = false)
    var termsVersion: Int,
    @Column(name = "terms_agreed_at", nullable = false)
    var termsAgreedAt: Instant,
) {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id")
    var id: Long? = null

    /** Null: the member may write. Nothing sets it yet (suspension comes in steps 14 and 15). */
    @Column(name = "write_suspended_at")
    var writeSuspendedAt: Instant? = null

    /** The admin's latest 닉네임 초기화 the member has not seen yet (spec 11.4); null = no notice. */
    @Column(name = "display_name_reset_at")
    var displayNameResetAt: Instant? = null

    // The 명함 (spec 6.2, V35). Owner-only: only `GET` and `PATCH /me` carry them.

    /** The 당번 학생; null when none was picked or the student is gone (`on delete set null`). */
    @Column(name = "duty_student_id")
    var dutyStudentId: Int? = null

    /** As [Namecard.code] left it. */
    @Column(name = "friend_code", length = Namecard.FRIEND_CODE_LENGTH)
    var friendCode: String? = null

    /** As [Namecard.code] left it. Never shown to anyone but the member. */
    @Column(name = "member_code", length = Namecard.MEMBER_CODE_LENGTH)
    var memberCode: String? = null

    @Convert(converter = NamecardBackgroundConverter::class)
    @Column(name = "namecard_background", nullable = false, length = 16)
    var namecardBackground: NamecardBackground = NamecardBackground.SKY

    @Convert(converter = NamecardLineModeConverter::class)
    @Column(name = "namecard_line_mode", nullable = false, length = 16)
    var namecardLineMode: NamecardLineMode = NamecardLineMode.OFFICIAL

    /** The member's own 대표 대사, as [Namecard.line] left it; kept when the mode changes. */
    @Column(name = "namecard_line", length = Namecard.LINE_LENGTH)
    var namecardLine: String? = null
}

/** A provider login of a member, table `user_identities`. One per provider and member. */
@Entity
@Table(name = "user_identities")
class UserIdentity(
    @Column(name = "user_id", nullable = false, updatable = false)
    var userId: Long,
    @Convert(converter = ProviderConverter::class)
    @Column(name = "provider", nullable = false, updatable = false, length = 16)
    var provider: Provider,
    /** The provider's subject (Google's `sub`). Never in the API, never in the logs. */
    @Column(name = "subject", nullable = false, updatable = false, length = MAX_SUBJECT_LENGTH)
    var subject: String,
    @Column(name = "created_at", nullable = false, updatable = false)
    var createdAt: Instant,
) {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id")
    var id: Long? = null

    companion object {
        /** `varchar(255)`: Google gives a subject of up to 255 ASCII characters. */
        const val MAX_SUBJECT_LENGTH = 255
    }
}

/** The one settings row, table `app_settings` (id 1, made by V4 with sign-up closed). */
@Entity
@Table(name = "app_settings")
class AppSettings(
    @Id
    @Column(name = "id")
    var id: Short,
    @Column(name = "signup_open", nullable = false)
    var signupOpen: Boolean,
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant,
    /** 조력자 찾기 (V102, assist board plan 14 R2): 빌려줘요 posts a member may have per server. */
    @Column(name = "assist_lend_max", nullable = false)
    var assistLendMax: Short,
    /** The same for 구해요. */
    @Column(name = "assist_seek_max", nullable = false)
    var assistSeekMax: Short,
    /** Members with a pending report that auto-hide a post. */
    @Column(name = "assist_report_threshold", nullable = false)
    var assistReportThreshold: Short,
) {
    companion object {
        const val ID: Short = 1

        /** Each assist number is a whole number from 1 to this (the V102 check). */
        const val ASSIST_MAX = 100
    }
}
