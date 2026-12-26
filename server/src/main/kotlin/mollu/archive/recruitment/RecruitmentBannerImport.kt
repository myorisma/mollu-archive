package mollu.archive.recruitment

import mollu.archive.basedata.ImportResult
import org.slf4j.LoggerFactory
import org.springframework.core.io.DefaultResourceLoader
import org.springframework.stereotype.Component
import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.json.JsonMapper
import tools.jackson.module.kotlin.KotlinModule
import tools.jackson.module.kotlin.readValue
import java.time.OffsetDateTime

/** One row of the banner file: the facts of one notice tab (plan 9 step 2). */
data class RecruitmentBannerRow(
    val source: String,
    val start: OffsetDateTime,
    val end: OffsetDateTime,
    val type: BannerType,
    val rerun: Boolean,
    val event: Int?,
    /** The ★3 pickup student first. */
    val students: List<Int>,
    /** Null: the type's default. */
    val scope: StackScope? = null,
    /** What the draft inferred, for the reviewer; never stored. */
    val check: String? = null,
    /**
     * [event] was read against the notice (plan 4.3a): with a null [event], the notice names none.
     * False: not read yet. File data only; [RecruitmentEventFill] carries a checked event to the database.
     */
    val eventChecked: Boolean = false,
    /** The period's pool (plan 3.1); it follows [type], so a given one that disagrees refuses the file. */
    val pool: RecruitmentPool? = null,
) {
    fun toInput() = RecruitmentBannerInput(start, end, type, rerun, event, students, scope, source)
}

data class RecruitmentBannerFile(
    @Suppress("PropertyName") val _comment: String? = null,
    /** The person's review is done (plan 9 step 4); the import refuses the file before that. */
    val reviewed: Boolean,
    val banners: List<RecruitmentBannerRow>,
)

/**
 * The one-time banner backfill (recruitment record plan 9 step 5): loads the reviewed banner file
 * into `recruitment_banners`: the notices not loaded yet are added, the loaded ones left to the admin.
 * Sends no request.
 */
@Component
class RecruitmentBannerImport(
    private val banners: RecruitmentBanners,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** Exit code 0 when loaded, 1 when the file cannot be read, is not reviewed or has a bad row. */
    fun run(location: String = LOCATION): Int {
        val file =
            try {
                parse(DefaultResourceLoader().getResource(location).inputStream.use { it.readBytes() })
            } catch (e: Exception) {
                log.error("Recruitment banner file {} cannot be read: {}", location, e.message)
                return ImportResult.EXIT_FAILED
            }
        if (!file.reviewed) {
            log.error("Recruitment banner file {} is not reviewed yet (\"reviewed\": false); nothing loaded", location)
            return ImportResult.EXIT_FAILED
        }
        val (added, skipped) =
            try {
                banners.import(file.banners)
            } catch (e: IllegalArgumentException) {
                log.error("Recruitment banner file {}: {}; nothing loaded", location, e.message)
                return ImportResult.EXIT_FAILED
            }
        log.info("Recruitment banners loaded: {} added, {} skipped (their notice is loaded already)", added, skipped)
        return 0
    }

    companion object {
        const val LOCATION = "classpath:base-data/recruitment-banners.json"

        private val mapper: JsonMapper =
            JsonMapper
                .builder()
                .addModule(KotlinModule.Builder().build())
                .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
                .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
                .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
                .build()

        fun parse(bytes: ByteArray): RecruitmentBannerFile =
            try {
                mapper.readValue(bytes)
            } catch (e: JacksonException) {
                throw IllegalArgumentException(e.originalMessage, e)
            }
    }
}
