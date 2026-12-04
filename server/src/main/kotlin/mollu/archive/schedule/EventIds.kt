package mollu.archive.schedule

/**
 * SchaleDB's event IDs. An event has one ID for every run (`game_events`, `event_pictures`), but
 * SchaleDB's list of open events names a rerun 10000 + the event ID (plan section 5), and a
 * confirmed entry written from that list may carry that form. The draft check, the names of the
 * admin screen and the forecast all read it here.
 */
object EventIds {
    /** An event's own ID. */
    val EVENT_IDS = 1..9999

    const val RERUN_ID_OFFSET = 10000

    /** A rerun's own ID: 10000 + an event ID, 10001 to 19999. */
    val RERUN_IDS = (RERUN_ID_OFFSET + EVENT_IDS.first)..(RERUN_ID_OFFSET + EVENT_IDS.last)

    /** The event ID of [id]: a rerun's own ID made the event's, any other ID as it is. */
    fun eventIdOf(id: Int): Int = if (id in RERUN_IDS) id - RERUN_ID_OFFSET else id
}
