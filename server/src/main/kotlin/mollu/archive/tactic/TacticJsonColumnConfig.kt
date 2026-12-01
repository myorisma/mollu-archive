package mollu.archive.tactic

import mollu.archive.tactic.document.TacticJson
import org.hibernate.cfg.MappingSettings
import org.hibernate.type.descriptor.WrapperOptions
import org.hibernate.type.descriptor.java.JavaType
import org.hibernate.type.format.FormatMapper
import org.hibernate.type.format.jackson.Jackson3JsonFormatMapper
import org.springframework.boot.hibernate.autoconfigure.HibernatePropertiesCustomizer
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import tools.jackson.core.JacksonException

/**
 * Hands the strict [TacticJson.mapper] to Hibernate for every JSON column (plan step 6, section 4
 * "어디에 붙이는가" 2; spec 10, step 6, note 1). The tactic's `document` and `draft` are the only
 * ones. Boot sets no JSON format mapper itself, and Hibernate's own default is loose: it is built
 * with Jackson 2's defaults and cuts `10001.5` down to `10001` in an integer place.
 *
 * The mapper is wrapped in [StoredJsonFormatMapper], so that a stored value that no longer reads
 * back fails without Jackson's message or cause in the log.
 */
@Configuration(proxyBeanMethods = false)
class TacticJsonColumnConfig {
    @Bean
    fun tacticJsonFormatMapper(): HibernatePropertiesCustomizer =
        HibernatePropertiesCustomizer { properties ->
            properties[MappingSettings.JSON_FORMAT_MAPPER] =
                StoredJsonFormatMapper(Jackson3JsonFormatMapper(TacticJson.mapper))
        }
}

/**
 * Hibernate's format mapper with its reads made quiet. [Jackson3JsonFormatMapper] is final, hence a
 * delegate.
 *
 * A read that Jackson refuses would reach the log as Hibernate's IllegalArgumentException with
 * Jackson's exception as its cause, and Jackson's message quotes the stored JSON. Here it becomes
 * an [UnreadableStoredJsonException] with the column type, the exception class and the masked path
 * only, and no cause. The tactic is not known at this level, and neither Tomcat's ERROR line nor
 * any request log names the address, so [TacticService] rethrows it with the public ID
 * ([UnreadableStoredJsonException.ofTactic]).
 *
 * The reads stay exactly as strict: the same mapper, the same failures, only another exception.
 * The writes are passed through unchanged: they write values the API has already read and checked.
 */
class StoredJsonFormatMapper(
    private val delegate: FormatMapper,
) : FormatMapper {
    override fun <T> fromString(
        charSequence: CharSequence,
        javaType: JavaType<T>,
        wrapperOptions: WrapperOptions,
    ): T =
        try {
            delegate.fromString(charSequence, javaType, wrapperOptions)
        } catch (error: IllegalArgumentException) {
            // Jackson3JsonFormatMapper wraps every JacksonException of a read this way.
            val cause = error.cause as? JacksonException ?: throw error
            throw unreadable(javaType, cause)
        }

    override fun <T> toString(
        value: T,
        javaType: JavaType<T>,
        wrapperOptions: WrapperOptions,
    ): String = delegate.toString(value, javaType, wrapperOptions)

    override fun supportsSourceType(sourceType: Class<*>): Boolean = delegate.supportsSourceType(sourceType)

    override fun supportsTargetType(targetType: Class<*>): Boolean = delegate.supportsTargetType(targetType)

    override fun <T> writeToTarget(
        value: T,
        javaType: JavaType<T>,
        target: Any,
        options: WrapperOptions,
    ) = delegate.writeToTarget(value, javaType, target, options)

    /** PostgreSQL's jsonb is read through [fromString]; a parser source is handled the same way. */
    override fun <T> readFromSource(
        javaType: JavaType<T>,
        source: Any,
        options: WrapperOptions,
    ): T =
        try {
            delegate.readFromSource(javaType, source, options)
        } catch (error: JacksonException) {
            throw unreadable(javaType, error)
        }

    private fun unreadable(
        javaType: JavaType<*>,
        error: JacksonException,
    ): UnreadableStoredJsonException = StoredTacticJson.unreadable("stored ${javaType.javaTypeClass.simpleName}", error)
}
