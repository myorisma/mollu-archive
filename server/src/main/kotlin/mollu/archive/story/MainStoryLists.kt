package mollu.archive.story

/** One volume of the checked list (spec 8): its 부, its label exactly as entered, its banner or none. */
data class MainStoryVolume(
    val part: Int,
    val volume: String,
    /** A `raid_pictures` `main-volume` name pinned in `RaidPictureHashes.MAIN_VOLUME`; null for the fallback plate. */
    val bannerSlug: String?,
)

/** An event whose story goes with a main story chapter (links plan 3); a rerun counts as its event. */
data class MainStoryEventLink(
    val eventId: Int,
    val part: Int,
    val volume: String,
    val chapter: Int,
)

/** The checked lists of spec 8 "`GET /stories/main` from 2026-12-28". The sources are in the docs. */
object MainStoryLists {
    /**
     * Every volume of a 부 in story order. A 부 goes in only when all its volumes so far are known, and
     * a banner slug only when an official notice or the user confirms the pair; a 부 not here is ordered
     * by date.
     */
    val VOLUMES: List<MainStoryVolume> = emptyList()

    /**
     * The labels must match the `main_story` entries exactly, or the link does not show. 「최종편」 is a
     * placeholder until 1부's labels are read from their notices (the volume list's pass).
     */
    val EVENT_LINKS: List<MainStoryEventLink> =
        listOf(
            MainStoryEventLink(821, 1, "최종편", 2),
            MainStoryEventLink(822, 1, "최종편", 3),
            MainStoryEventLink(823, 1, "최종편", 4),
            MainStoryEventLink(701, 1, "Ex. 데카그라마톤 편", 1),
            MainStoryEventLink(854, 1, "Ex. 데카그라마톤 편", 3),
            MainStoryEventLink(857, 2, "Ex. 로어추적 편", 1),
            MainStoryEventLink(858, 2, "Ex. 로어추적 편", 2),
            MainStoryEventLink(863, 2, "Ex. 로어추적 편", 3),
        )
}
