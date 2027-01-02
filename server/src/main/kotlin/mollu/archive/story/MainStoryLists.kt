package mollu.archive.story

import mollu.archive.schedule.MainStoryHalf
import mollu.archive.schedule.MainStoryHalf.FIRST
import mollu.archive.schedule.MainStoryHalf.SECOND

/** One volume of the checked list (spec 8): its 부, its label exactly as entered, its banner or none. */
data class MainStoryVolume(
    val part: Int,
    val volume: String,
    /** A `raid_pictures` `main-volume` name pinned in `RaidPictureHashes.MAIN_VOLUME`; null for no plate. */
    val bannerSlug: String?,
)

/** An event whose story goes with a main story chapter (links plan 3); a rerun counts as its event. */
data class MainStoryEventLink(
    val eventId: Int,
    val part: Int,
    val volume: String,
    val chapter: Int,
)

/** The Korean episodes of one half of a split chapter (spec 8 "From 2027-01-02"), counted within the chapter. */
data class MainStoryEpisodes(
    val part: Int,
    val volume: String,
    val chapter: Int,
    val half: MainStoryHalf,
    val from: Int,
    val to: Int,
)

/** The checked lists of spec 8 "`GET /stories/main` from 2026-12-28". The sources are in the docs. */
object MainStoryLists {
    /**
     * Every volume of a 부 in story order. A 부 goes in only when all its volumes so far are known, and
     * a banner slug only when an official notice or the user confirms the pair; a 부 not here is ordered
     * by date. The order is the game menu's (user, 2026-12-28); a prologue is the volume 「프롤로그」.
     */
    val VOLUMES: List<MainStoryVolume> =
        listOf(
            "프롤로그" to null,
            "Vol.1 대책위원회 편" to null,
            "Vol.2 태엽감는 꽃의 파반느 편" to null,
            "Vol.3 에덴조약 편" to null,
            "Vol.4 카르바노그의 토끼 편" to "vol-4",
            "Vol.5 백화요란 편" to "vol-5",
            "Vol.6 흘러간 시간들의 오라토리오 편" to "vol-6",
            "최종편" to null,
            "Ex. 데카그라마톤 편" to null,
        ).map { (volume, banner) -> MainStoryVolume(1, volume, banner) } +
            // The 2부 slugs run one number ahead of the volume: matched by name, not number.
            listOf(
                "프롤로그" to "part2-prologue",
                "Vol.0 총학생회 편" to "part2-vol-1",
                "Vol.1 불꽃과 그림자 편" to "part2-vol-2",
                "Vol.2 오디세이아 편" to "part2-vol-3",
                "Ex. 로어추적 편" to null,
            ).map { (volume, banner) -> MainStoryVolume(2, volume, banner) }

    /** The labels must match the `main_story` entries exactly, or the link does not show; [VOLUMES] holds them. */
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

    /**
     * Each half's Korean episodes, from its Korean update notice; 후반 goes on where 전반 ended. A split
     * chapter gets its lines with the release after its notice; until then it has none (null).
     */
    val EPISODES: List<MainStoryEpisodes> =
        listOf(
            MainStoryEpisodes(1, "Vol.2 태엽감는 꽃의 파반느 편", 2, FIRST, 1, 10),
            MainStoryEpisodes(1, "Vol.2 태엽감는 꽃의 파반느 편", 2, SECOND, 11, 25),
            MainStoryEpisodes(1, "Vol.3 에덴조약 편", 1, FIRST, 1, 9),
            MainStoryEpisodes(1, "Vol.3 에덴조약 편", 1, SECOND, 10, 17),
            MainStoryEpisodes(1, "Vol.3 에덴조약 편", 2, FIRST, 1, 9),
            MainStoryEpisodes(1, "Vol.3 에덴조약 편", 2, SECOND, 10, 20),
            MainStoryEpisodes(1, "Vol.3 에덴조약 편", 3, FIRST, 1, 9),
            MainStoryEpisodes(1, "Vol.3 에덴조약 편", 3, SECOND, 10, 25),
            MainStoryEpisodes(1, "Vol.4 카르바노그의 토끼 편", 1, FIRST, 1, 11),
            MainStoryEpisodes(1, "Vol.4 카르바노그의 토끼 편", 1, SECOND, 12, 20),
            MainStoryEpisodes(1, "Vol.4 카르바노그의 토끼 편", 2, FIRST, 1, 10),
            MainStoryEpisodes(1, "Vol.4 카르바노그의 토끼 편", 2, SECOND, 11, 24),
            MainStoryEpisodes(1, "Vol.5 백화요란 편", 1, FIRST, 1, 13),
            MainStoryEpisodes(1, "Vol.5 백화요란 편", 1, SECOND, 14, 26),
            MainStoryEpisodes(2, "Vol.2 오디세이아 편", 1, FIRST, 1, 8),
            MainStoryEpisodes(2, "Vol.2 오디세이아 편", 1, SECOND, 9, 14),
        )
}
