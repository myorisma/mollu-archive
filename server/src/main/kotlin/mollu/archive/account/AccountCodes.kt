package mollu.archive.account

import com.fasterxml.jackson.annotation.JsonValue
import jakarta.persistence.AttributeConverter
import jakarta.persistence.Converter

/**
 * Code values of the accounts (plan step 5, sections 3 and 6). The database and the API use the
 * same lowercase [code], as the base data does. JPA writes them through the converters below:
 * `@Enumerated(STRING)` would write the constant name (`MEMBER`), which the check constraints of
 * V4 reject.
 */
interface AccountCode {
    @get:JsonValue
    val code: String
}

/** `users.role`. An admin is also a member: its login holds both Spring roles. */
enum class Role(
    override val code: String,
) : AccountCode {
    MEMBER("member"),
    ADMIN("admin"),
    ;

    companion object {
        fun fromCode(code: String): Role? = entries.firstOrNull { it.code == code }
    }
}

/** `user_identities.provider`: where a member logs in: Google or Discord. A passkey is no provider. */
enum class Provider(
    override val code: String,
) : AccountCode {
    GOOGLE("google"),
    DISCORD("discord"),
    ;

    companion object {
        fun fromCode(code: String): Provider? = entries.firstOrNull { it.code == code }
    }
}

/** Why a provider's login waits in the session (plan step 5, section 5). Not stored in a table. */
enum class PendingReason(
    override val code: String,
) : AccountCode {
    /** Not a member yet: sign-up with the terms, the age check and a display name. */
    SIGNUP("signup"),

    /** A member whose accepted terms version is older than the current one: agree again. */
    RECONSENT("reconsent"),
    ;

    companion object {
        fun fromCode(code: String): PendingReason? = entries.firstOrNull { it.code == code }
    }
}

@Converter
class RoleConverter : AttributeConverter<Role, String> {
    override fun convertToDatabaseColumn(attribute: Role?): String? = attribute?.code

    override fun convertToEntityAttribute(dbData: String?): Role? =
        dbData?.let { Role.fromCode(it) ?: throw IllegalStateException("Unknown role \"$it\"") }
}

@Converter
class ProviderConverter : AttributeConverter<Provider, String> {
    override fun convertToDatabaseColumn(attribute: Provider?): String? = attribute?.code

    override fun convertToEntityAttribute(dbData: String?): Provider? =
        dbData?.let { Provider.fromCode(it) ?: throw IllegalStateException("Unknown provider \"$it\"") }
}

/** `member_game_profiles.server`: the game server a profile is for, the tactics' codes. */
enum class GameServer(
    override val code: String,
) : AccountCode {
    KR("kr"),
    JP("jp"),
    ;

    companion object {
        fun fromCode(code: String): GameServer? = entries.firstOrNull { it.code == code }
    }
}

/** `users.namecard_background`: the 명함's cover (spec 6.2), CSS only. */
enum class NamecardBackground(
    override val code: String,
) : AccountCode {
    SKY("sky"),
    SUNSET("sunset"),
    NIGHT("night"),
    TRIANGLES("triangles"),
    PLATE("plate"),
    ;

    companion object {
        fun fromCode(code: String): NamecardBackground? = entries.firstOrNull { it.code == code }
    }
}

/** `users.namecard_line_mode`: which 대표 대사 the 명함 shows (spec 6.2). */
enum class NamecardLineMode(
    override val code: String,
) : AccountCode {
    /** The 당번 학생's recruit line (`students.official_line`). */
    OFFICIAL("official"),

    /** The member's own line (`users.namecard_line`). */
    CUSTOM("custom"),
    HIDDEN("hidden"),
    ;

    companion object {
        fun fromCode(code: String): NamecardLineMode? = entries.firstOrNull { it.code == code }
    }
}

@Converter
class NamecardBackgroundConverter : AttributeConverter<NamecardBackground, String> {
    override fun convertToDatabaseColumn(attribute: NamecardBackground?): String? = attribute?.code

    override fun convertToEntityAttribute(dbData: String?): NamecardBackground? =
        dbData?.let { NamecardBackground.fromCode(it) ?: throw IllegalStateException("Unknown background \"$it\"") }
}

@Converter
class NamecardLineModeConverter : AttributeConverter<NamecardLineMode, String> {
    override fun convertToDatabaseColumn(attribute: NamecardLineMode?): String? = attribute?.code

    override fun convertToEntityAttribute(dbData: String?): NamecardLineMode? =
        dbData?.let { NamecardLineMode.fromCode(it) ?: throw IllegalStateException("Unknown line mode \"$it\"") }
}
