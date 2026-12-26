package mollu.archive.basedata.schaledb

/**
 * The made-up SchaleDB files in `src/test/resources/basedata/schaledb/` (plan step 3, section 7).
 * A variant replaces one file with a file from `variants/`, for example
 * `files(students = "students-changed.min.json")`. The optional files can also be replaced by
 * [OptionalFile.Unavailable].
 */
object SchaleDbFixtures {
    const val FOLDER = "basedata/schaledb/"

    fun files(
        config: String? = null,
        students: String? = null,
        raids: String? = null,
        events: OptionalFile? = null,
        localization: OptionalFile? = null,
        items: OptionalFile? = null,
        equipment: OptionalFile? = null,
        enemies: OptionalFile? = null,
        groups: OptionalFile? = null,
        currency: OptionalFile? = null,
        furniture: OptionalFile? = null,
    ): SchaleDbFiles =
        SchaleDbFiles(
            config = read(config?.let { "variants/$it" } ?: "config.min.json"),
            students = read(students?.let { "variants/$it" } ?: "students.min.json"),
            raids = read(raids?.let { "variants/$it" } ?: "raids.min.json"),
            events = events ?: optional("events.min.json"),
            localization = localization ?: optional("localization.min.json"),
            items = items ?: optional("items.min.json"),
            equipment = equipment ?: optional("equipment.min.json"),
            enemies = enemies ?: optional("enemies.min.json"),
            groups = groups ?: optional("groups.min.json"),
            currency = currency ?: optional("currency.min.json"),
            furniture = furniture ?: optional("furniture.min.json"),
        )

    /** A fixture as an optional file: `events.min.json` or `variants/<name>`. */
    fun optional(path: String): OptionalFile = OptionalFile.Read(read(path))

    /** Text handed in as an optional file. */
    fun text(json: String): OptionalFile = OptionalFile.Read(json.toByteArray())

    fun read(path: String): ByteArray =
        checkNotNull(SchaleDbFixtures::class.java.classLoader.getResourceAsStream(FOLDER + path)) {
            "no test resource $FOLDER$path"
        }.use { it.readBytes() }
}

/** The same files with some replaced. */
fun SchaleDbFiles.copy(
    config: ByteArray = this.config,
    students: ByteArray = this.students,
    raids: ByteArray = this.raids,
    events: OptionalFile = this.events,
    localization: OptionalFile = this.localization,
    items: OptionalFile = this.items,
    equipment: OptionalFile = this.equipment,
    enemies: OptionalFile = this.enemies,
    groups: OptionalFile = this.groups,
    currency: OptionalFile = this.currency,
    furniture: OptionalFile = this.furniture,
): SchaleDbFiles =
    SchaleDbFiles(config, students, raids, events, localization, items, equipment, enemies, groups, currency, furniture)
