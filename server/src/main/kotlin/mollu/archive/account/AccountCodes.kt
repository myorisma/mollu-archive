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
