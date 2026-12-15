package mollu.archive.home

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetTakedown
import mollu.archive.assets.AssetsProperties
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.ScheduleEntries
import mollu.archive.schedule.ScheduleEntryInput
import mollu.archive.schedule.ScheduleNames
import mollu.archive.schedule.ScheduleRegion
import mollu.archive.schedule.entryView
import org.jooq.DSLContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import java.time.ZoneId
import io.swagger.v3.oas.annotations.media.Content as MediaContent

data class HomeResponse(
    /** The current Korean month's, by day then ID, one per character. */
    val birthdays: List<HomeBirthday>,
    /** The latest three Korean notices of the confirmed schedule, newest first. */
    val updateNotes: List<HomeUpdateNote>,
)

data class HomeBirthday(
    val id: Int,
    val name: String,
    val month: Int,
    val day: Int,
    /** Null when the picture is missing or taken down, as a pickup student's. */
    val collectionUrl: String?,
    val imageUrl: String?,
)

data class HomeUpdateNote(
    val sourceUrl: String,
    /** `YYYY-MM-DD`. */
    val noticeDate: String,
    /** By start, as the admin schedule view shows them. */
    val entries: List<ScheduleEntryInput>,
    /** What these entries point at, as the admin schedule view resolves it. */
    val names: ScheduleNames,
)

/**
 * `GET /api/v1/home` (spec 8, home plan 7): the home's birthdays and game update notes. The open
 * items come from `GET /forecast`. Anyone may read it, signed in or not.
 */
@RestController
@RequestMapping("/api/v1")
class HomeController(
    private val home: HomeService,
) {
    @GetMapping("/home")
    @ApiResponse(
        responseCode = "200",
        description = "This Korean month's birthdays and the latest three Korean schedule notices.",
        content = [MediaContent(schema = Schema(implementation = HomeResponse::class))],
    )
    fun home(): HomeResponse = home.home(Instant.now())
}

@Service
class HomeService(
    private val dsl: DSLContext,
    private val assets: AssetsProperties,
) {
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun home(now: Instant): HomeResponse = HomeResponse(birthdays(now), updateNotes())

    /**
     * Home plan 4: the students born in the current Korean month, one per character. A costume form
     * "이름(옷)" shares its base student's birthday; the student named the base name stands for the
     * character, or the lowest ID when only costume forms exist.
     */
    private fun birthdays(now: Instant): List<HomeBirthday> {
        val month = now.atZone(KST).monthValue
        val takenDown =
            AssetTakedown.takenDownOf(
                dsl,
                listOf(AssetPrefixes.STUDENT_ICON, AssetPrefixes.STUDENT_COLLECTION),
            )
        return dsl
            .select(STUDENTS.ID, STUDENTS.NAME, STUDENTS.BIRTH_DAY, STUDENTS.IMAGE_KEY, STUDENTS.COLLECTION_KEY)
            .from(STUDENTS)
            .where(STUDENTS.BIRTH_MONTH.eq(month.toShort()))
            .orderBy(STUDENTS.ID)
            .fetch()
            .groupBy { baseName(it.value2()!!) }
            .map { (base, forms) -> forms.firstOrNull { it.value2() == base } ?: forms.first() }
            .map {
                HomeBirthday(
                    id = it.value1()!!,
                    name = it.value2()!!,
                    month = month,
                    day = it.value3()!!.toInt(),
                    collectionUrl =
                        if (AssetPrefixes.STUDENT_COLLECTION in takenDown) null else assets.urlOf(it.value5()),
                    imageUrl = if (AssetPrefixes.STUDENT_ICON in takenDown) null else assets.urlOf(it.value4()),
                )
            }.sortedWith(compareBy({ it.day }, { it.id }))
    }

    /** Home plan 5.1: the latest three `kr` notices by notice date, each with its entries' names. */
    private fun updateNotes(): List<HomeUpdateNote> {
        val entries = ScheduleEntries(dsl)
        // Read in notice date order (newest first), then address, then start.
        return entries
            .read()
            .filter { it.region == ScheduleRegion.KR }
            .groupBy { it.sourceUrl }
            .values
            .take(NOTES)
            .map { rows ->
                HomeUpdateNote(
                    sourceUrl = rows.first().sourceUrl,
                    noticeDate = rows.first().noticeDate.toString(),
                    entries = rows.map { entryView(it.startsAt, it.endsAt, it.afterMaintenance, it.details) },
                    names = entries.names(rows.map { it.details }),
                )
            }
    }

    companion object {
        private val KST: ZoneId = ZoneId.of("Asia/Seoul")
        private const val NOTES = 3
        private val COSTUME = Regex("""^(.+)\((.+)\)$""")

        private fun baseName(name: String): String = COSTUME.matchEntire(name)?.groupValues?.get(1) ?: name
    }
}
