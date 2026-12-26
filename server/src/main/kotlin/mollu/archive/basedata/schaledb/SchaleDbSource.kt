package mollu.archive.basedata.schaledb

import mollu.archive.basedata.ImportProperties
import org.springframework.core.io.DefaultResourceLoader
import java.io.IOException

/**
 * Where one import run gets the SchaleDB files from (plan step 3, section 5). The import does not
 * know whether they come over HTTP or from a folder.
 */
fun interface SchaleDbSource {
    /**
     * The files, in memory. Throws [SchaleDbSourceException] when one of the three needed
     * files cannot be had; the optional files are then [OptionalFile.Unavailable] instead.
     */
    fun fetch(): SchaleDbFiles

    companion object {
        const val CONFIG_FILE = "config.min.json"
        const val STUDENTS_FILE = "students.min.json"
        const val RAIDS_FILE = "raids.min.json"

        /** The future schedule's event periods (plan 2026-11-29-future-schedule, 3.3). */
        const val EVENTS_FILE = "events.min.json"

        /** Only its `EventName` is read. */
        const val LOCALIZATION_FILE = "localization.min.json"

        /** The event currencies' bonus students, which give a welfare student's event. */
        const val ITEMS_FILE = "items.min.json"

        /** The equipment tiers of the student detail (spec 11.2; Step 12 plan A4.2, Q1). */
        const val EQUIPMENT_FILE = "equipment.min.json"

        /** The enemy stats behind the boss stats (spec 11.2 "Enemy stats from SchaleDB"). */
        const val ENEMIES_FILE = "enemies.min.json"

        /** The random reward groups of the event stages (spec 11.2); not under `kr/`. */
        const val GROUPS_FILE = "groups.min.json"

        /** The reward currencies' names (spec 11.2 "Currency names from SchaleDB"). */
        const val CURRENCY_FILE = "currency.min.json"

        /** Only the trophies' ids and names (spec 11.2 "Trophy names from SchaleDB"). */
        const val FURNITURE_FILE = "furniture.min.json"
    }
}

/**
 * Reads the files from one folder: `file:<folder>` (files saved by hand, to import without the
 * internet) or `classpath:<folder>` (tests). The folder holds `config.min.json`,
 * `students.min.json`, `raids.min.json`, `events.min.json`, `localization.min.json`,
 * `items.min.json`, `equipment.min.json`, `enemies.min.json`, `groups.min.json`, `currency.min.json` and
 * `furniture.min.json` side by side; the last eight may be missing (the run then logs an ERROR).
 */
class DirectorySchaleDbSource(
    location: String,
) : SchaleDbSource {
    private val folder = if (location.endsWith("/")) location else "$location/"

    override fun fetch(): SchaleDbFiles =
        SchaleDbFiles(
            config = read(SchaleDbSource.CONFIG_FILE),
            students = read(SchaleDbSource.STUDENTS_FILE),
            raids = read(SchaleDbSource.RAIDS_FILE),
            events = readOptional(SchaleDbSource.EVENTS_FILE),
            localization = readOptional(SchaleDbSource.LOCALIZATION_FILE),
            items = readOptional(SchaleDbSource.ITEMS_FILE),
            equipment = readOptional(SchaleDbSource.EQUIPMENT_FILE),
            enemies = readOptional(SchaleDbSource.ENEMIES_FILE),
            groups = readOptional(SchaleDbSource.GROUPS_FILE),
            currency = readOptional(SchaleDbSource.CURRENCY_FILE),
            furniture = readOptional(SchaleDbSource.FURNITURE_FILE),
        )

    private fun read(name: String): ByteArray {
        val resource = DefaultResourceLoader().getResource(folder + name)
        return try {
            resource.inputStream.use { it.readBytes() }
        } catch (e: IOException) {
            throw SchaleDbSourceException("$folder$name cannot be read: ${e.message}", e)
        }
    }

    private fun readOptional(name: String): OptionalFile =
        try {
            OptionalFile.Read(read(name))
        } catch (e: SchaleDbSourceException) {
            OptionalFile.Unavailable(e.message.orEmpty())
        }

    override fun toString(): String = folder
}

/**
 * Picks the source for `mollu.import.source` when a run starts, not when the beans are wired, so
 * that a bad setting fails the run (and is recorded) instead of the application context.
 *
 * - empty (the default): [HttpSchaleDbSource] from `mollu.import.schaledb.base-url` with the
 *   `mollu.import.http.*` settings
 * - `file:<folder>` or `classpath:<folder>`: [DirectorySchaleDbSource]
 */
object SchaleDbSources {
    private val DIRECTORY_PREFIXES = listOf("file:", "classpath:")

    fun open(properties: ImportProperties): SchaleDbSource {
        val location = properties.source?.trim().orEmpty()
        return when {
            location.isEmpty() -> {
                HttpSchaleDbSource(
                    baseUrl = properties.schaledb.baseUrl,
                    connectTimeout = properties.http.connectTimeout,
                    readTimeout = properties.http.readTimeout,
                    maxBytes = properties.http.maxBytes,
                )
            }

            DIRECTORY_PREFIXES.any(location::startsWith) -> {
                DirectorySchaleDbSource(location)
            }

            else -> {
                throw SchaleDbSourceException(
                    "unknown mollu.import.source \"${location.take(MAX_QUOTED)}\": expected file:<folder>, " +
                        "classpath:<folder> or nothing (HTTP from mollu.import.schaledb.base-url)",
                )
            }
        }
    }

    private const val MAX_QUOTED = 100
}

/** The files cannot be had: the run fails and no data is written. */
class SchaleDbSourceException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
