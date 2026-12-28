package mollu.archive.basedata

import mollu.archive.MolluArchiveApplication
import mollu.archive.assets.BossArtKind
import mollu.archive.assets.EventPictureKind
import mollu.archive.assets.StoryPictureKind
import mollu.archive.basedata.images.BossArtFiller
import mollu.archive.basedata.images.BossBannerFiller
import mollu.archive.basedata.images.ClassImageFiller
import mollu.archive.basedata.images.DetailPictureFiller
import mollu.archive.basedata.images.EventPictureFiller
import mollu.archive.basedata.images.PortraitBoxFiller
import mollu.archive.basedata.images.RaidPictureFiller
import mollu.archive.basedata.images.StoryPictureFiller
import mollu.archive.basedata.images.StudentArtCopier
import mollu.archive.basedata.images.UiIconCopier
import mollu.archive.officialpicture.OfficialPictureFetchStep
import mollu.archive.officialpicture.OfficialPictureUploadStep
import mollu.archive.picture.CardPictureCleanup
import mollu.archive.picture.CardPictureWorker
import mollu.archive.ranking.RankingImportRun
import mollu.archive.recruitment.RecruitmentBannerImport
import mollu.archive.recruitment.RecruitmentEventFill
import mollu.archive.recruitment.RecruitmentEventProposal
import org.slf4j.LoggerFactory
import org.springframework.boot.ApplicationArguments
import org.springframework.boot.Banner
import org.springframework.boot.WebApplicationType
import org.springframework.boot.builder.SpringApplicationBuilder
import org.springframework.context.ConfigurableApplicationContext

/** A command that runs instead of the web app (plan step 3, section 5, entry point). */
enum class BaseDataCommand(
    val argument: String,
) {
    IMPORT_BASE_DATA("import-base-data"),

    /**
     * Copies the student icons into the asset store (plan step 4, section 7), then the terrain
     * and type icons (step 11d). Run after the import.
     */
    COPY_STUDENT_ICONS("copy-student-icons"),

    /**
     * Copies the students' upper-body or full-body pictures, the kind in `mollu.student-art.kind`,
     * into the asset store (plan step 4b, section 4.2). Run after the import.
     */
    COPY_STUDENT_ART("copy-student-art"),

    /**
     * Records the class lettering that a person uploaded from a local folder into `ui_icons`
     * (step 11d, spec 11.1). Sends no request.
     */
    FILL_CLASS_IMAGES("fill-class-images"),

    /**
     * Records the game UI pictures of the formation card and the undo buttons that a person uploaded
     * from a local folder into `ui_icons` (spec 11.1, direction.md 27). Sends no request.
     */
    FILL_UI_SPRITES("fill-ui-sprites"),

    /**
     * Records the boss banners that a person uploaded from a local folder into `bosses` (step
     * 11e, spec 11.1). Sends no request. Run after the import.
     */
    FILL_BOSS_BANNERS("fill-boss-banners"),

    /**
     * Records the bosses' Insane illustrations that a person uploaded from a local folder into
     * `bosses` (spec 11.1, the My tactics card). Sends no request. Run after the import.
     */
    FILL_BOSS_INSANE("fill-boss-insane"),

    /**
     * Records the bosses' lobby backgrounds by terrain that a person uploaded from a local folder
     * into `boss_lobby_backgrounds` (spec 11.1, the My tactics card). Sends no request. Run after the
     * import.
     */
    FILL_BOSS_LOBBY_BG("fill-boss-lobby-bg"),

    /**
     * Records the 미래시 event banners that a person uploaded from a local folder into
     * event_pictures (spec 6.2, 11.1). Sends no request.
     */
    FILL_EVENT_BANNERS("fill-event-banners"),

    /**
     * Records the 미래시 round event pictures that a person uploaded from a local folder into
     * event_pictures (spec 6.2, 11.1). Sends no request.
     */
    FILL_EVENT_ENTER("fill-event-enter"),

    /**
     * Records the home's event main pictures that a person uploaded from a local folder into
     * event_pictures (spec 6.2, 11.1). Sends no request.
     */
    FILL_EVENT_MAIN("fill-event-main"),

    /**
     * Records the home's event title logos that a person uploaded from a local folder into
     * event_pictures (spec 6.2, 11.1). Sends no request.
     */
    FILL_EVENT_LOGO("fill-event-logo"),

    /**
     * Records the home's event key art that a person uploaded from a local folder into
     * event_pictures (spec 6.2, 11.1 v1.207). Sends no request.
     */
    FILL_EVENT_KEY_ART("fill-event-key-art"),

    /**
     * Records the home's main story chapter key art that a person uploaded from a local folder into
     * story_pictures (spec 6.2, 11.1 "Main story chapter key art"). Sends no request.
     */
    FILL_STORY_MAIN_CHAPTER("fill-story-main-chapter"),

    /**
     * Records the 미래시 card pictures (제약해제결전 bosses and background, drill enemies and rule
     * icons, 전술 대회 maps) that a person uploaded from a local folder into raid_pictures (spec 6.2,
     * 11.1). Sends no request.
     */
    FILL_RAID_PICTURES("fill-raid-pictures"),

    /**
     * Records the student detail pictures (school emblems, weapon pictures, skill icons, equipment
     * icons, 애용품 pictures, gift icons) that a person uploaded from a local folder into
     * detail_pictures (Step 12 plan A8). Sends no request.
     */
    FILL_DETAIL_PICTURES("fill-detail-pictures"),

    /**
     * Measures the opaque box of every stored full-body picture that has none yet (V59) and records
     * it in `students.portrait_box`. Reads the store, sends no request.
     */
    FILL_PORTRAIT_BOXES("fill-portrait-boxes"),

    /**
     * Carries out the card picture jobs the web app left in the spool: uploads, copies and deletes
     * in the asset store, and CDN invalidations (Step 14b, card pictures plan 11.1 B). Production
     * runs it as the worker unit, started on new jobs and by a timer for the retries.
     */
    CARD_PICTURE_WORKER("card-picture-worker"),

    /**
     * The daily card picture cleanup (card pictures plan 3.4, 5.1): orphaned and given-up uploads,
     * delete jobs for removed pictures still in the store, copy jobs for copies not stored, keys
     * without a row, and removed rows past 30 days.
     */
    CLEAN_CARD_PICTURES("clean-card-pictures"),

    /**
     * Fetches the waiting official picture requests the admin saved, checks and converts each into the
     * picture folder (official picture fetch plan, section 3). Production runs it as its own unit with no
     * AWS role and no inside address.
     */
    FETCH_OFFICIAL_PICTURES("fetch-official-pictures"),

    /**
     * Uploads the fetched official pictures from the picture folder into the asset store and marks each
     * request done with its key (official picture fetch plan, section 3). Production runs it as
     * mollu-copy, the user with the asset role, started when a fetch run ends, or by its timer.
     */
    UPLOAD_OFFICIAL_PICTURES("upload-official-pictures"),

    /**
     * Loads the reviewed recruitment banner file into `recruitment_banners` (recruitment record plan
     * 9 step 5). Sends no request. Run after the import (the pickup students must be there).
     */
    IMPORT_RECRUITMENT_BANNERS("import-recruitment-banners"),

    /**
     * Writes the banner to event proposal of every row of the banner file, for a person to check
     * against the notices (old rule and banner pictures plan 4.3). Sends no request, writes no banner.
     */
    PROPOSE_RECRUITMENT_EVENTS("propose-recruitment-events"),

    /**
     * Sets the event run of the loaded banners from the checked rows of the banner file, only where
     * none is set (old rule and banner pictures plan 4.3a). Sends no request.
     */
    FILL_RECRUITMENT_EVENTS("fill-recruitment-events"),

    /**
     * Imports the Japan ranking data (japan ranking stats plan 4): the manifest, then each raid that is
     * new, changed or due, newest first. `--season=YYYYMMDD` takes one raid by its Japanese start date,
     * `--limit=N` at most N raids, `--source=<folder>` a folder of copies in place of the address, and
     * `--clear` alone deletes every ranking row. Production runs it as its own unit, off until enabled.
     */
    IMPORT_RANKING_STATS("import-ranking-stats"),
}

/**
 * The command path of `main`. The web path never comes here and never calls `exitProcess`: under
 * systemd (`Restart=on-failure`) a web app that exits 0 right after start-up would stay down.
 */
object BaseDataCli {
    private val log = LoggerFactory.getLogger(javaClass)

    /** The command named by the first argument, or null for the web app (any other arguments). */
    fun parse(args: Array<String>): BaseDataCommand? {
        val first = args.firstOrNull() ?: return null
        return BaseDataCommand.entries.firstOrNull { it.argument == first }
    }

    /**
     * Runs [command] in a context without a web server and returns the exit code (0, 2 or 1, see
     * [ImportResult.exitCode]; the picture copies use the same meaning). [args] are the arguments after
     * the command; they go to Spring, so `--mollu.import.source=file:C:/tmp/schaledb` works.
     */
    fun run(
        command: BaseDataCommand,
        args: Array<String>,
    ): Int {
        val context =
            try {
                start(args)
            } catch (e: RuntimeException) {
                // Spring has logged the cause at ERROR already.
                log.debug("The {} context did not start", command.argument, e)
                return ImportResult.EXIT_FAILED
            }
        return context.use {
            when (command) {
                BaseDataCommand.IMPORT_BASE_DATA -> {
                    it.getBean(BaseDataImporter::class.java).run(ImportTrigger.COMMAND).exitCode
                }

                BaseDataCommand.COPY_STUDENT_ICONS -> {
                    copyIcons(it)
                }

                BaseDataCommand.COPY_STUDENT_ART -> {
                    it.getBean(StudentArtCopier::class.java).runArtCommand().exitCode
                }

                BaseDataCommand.FILL_CLASS_IMAGES -> {
                    it.getBean(ClassImageFiller::class.java).run().exitCode
                }

                BaseDataCommand.FILL_UI_SPRITES -> {
                    it.getBean(ClassImageFiller::class.java).runUiSprites()
                }

                BaseDataCommand.FILL_BOSS_BANNERS -> {
                    it.getBean(BossBannerFiller::class.java).run().exitCode
                }

                BaseDataCommand.FILL_BOSS_INSANE -> {
                    it.getBean(BossArtFiller::class.java).run(BossArtKind.INSANE).exitCode
                }

                BaseDataCommand.FILL_BOSS_LOBBY_BG -> {
                    it.getBean(BossArtFiller::class.java).run(BossArtKind.LOBBY_BG).exitCode
                }

                BaseDataCommand.FILL_EVENT_BANNERS -> {
                    it.getBean(EventPictureFiller::class.java).run(EventPictureKind.BANNER).exitCode
                }

                BaseDataCommand.FILL_EVENT_ENTER -> {
                    it.getBean(EventPictureFiller::class.java).run(EventPictureKind.ENTER).exitCode
                }

                BaseDataCommand.FILL_EVENT_MAIN -> {
                    it.getBean(EventPictureFiller::class.java).run(EventPictureKind.MAIN).exitCode
                }

                BaseDataCommand.FILL_EVENT_LOGO -> {
                    it.getBean(EventPictureFiller::class.java).run(EventPictureKind.LOGO).exitCode
                }

                BaseDataCommand.FILL_EVENT_KEY_ART -> {
                    it.getBean(EventPictureFiller::class.java).run(EventPictureKind.KEY_ART).exitCode
                }

                BaseDataCommand.FILL_STORY_MAIN_CHAPTER -> {
                    it.getBean(StoryPictureFiller::class.java).run(StoryPictureKind.MAIN_CHAPTER).exitCode
                }

                BaseDataCommand.FILL_RAID_PICTURES -> {
                    it.getBean(RaidPictureFiller::class.java).run().exitCode
                }

                BaseDataCommand.FILL_DETAIL_PICTURES -> {
                    it.getBean(DetailPictureFiller::class.java).run().exitCode
                }

                BaseDataCommand.FILL_PORTRAIT_BOXES -> {
                    it.getBean(PortraitBoxFiller::class.java).run().exitCode
                }

                BaseDataCommand.CARD_PICTURE_WORKER -> {
                    it.getBean(CardPictureWorker::class.java).run().exitCode
                }

                BaseDataCommand.CLEAN_CARD_PICTURES -> {
                    it.getBean(CardPictureCleanup::class.java).run().exitCode
                }

                BaseDataCommand.FETCH_OFFICIAL_PICTURES -> {
                    it.getBean(OfficialPictureFetchStep::class.java).run().exitCode
                }

                BaseDataCommand.UPLOAD_OFFICIAL_PICTURES -> {
                    it.getBean(OfficialPictureUploadStep::class.java).run().exitCode
                }

                BaseDataCommand.IMPORT_RECRUITMENT_BANNERS -> {
                    it.getBean(RecruitmentBannerImport::class.java).run()
                }

                BaseDataCommand.PROPOSE_RECRUITMENT_EVENTS -> {
                    it.getBean(RecruitmentEventProposal::class.java).run()
                }

                BaseDataCommand.FILL_RECRUITMENT_EVENTS -> {
                    it.getBean(RecruitmentEventFill::class.java).run()
                }

                BaseDataCommand.IMPORT_RANKING_STATS -> {
                    it.getBean(RankingImportRun::class.java).run(it.getBean(ApplicationArguments::class.java))
                }
            }
        }
    }

    /**
     * The student icons, then the terrain and type icons (step 11d), in one command and so one
     * production unit. The second copy does not start when the first stopped on block signals: the
     * same source would be asked again. The exit code is the worse of the two (1 over 2 over 0).
     */
    private fun copyIcons(context: ConfigurableApplicationContext): Int {
        val students = context.getBean(StudentArtCopier::class.java).run()
        if (students.blocked) {
            log.warn("UI icon copy skipped: the student icon copy stopped on block signals")
            return students.exitCode
        }
        val icons = context.getBean(UiIconCopier::class.java).run()
        return worse(students.exitCode, icons.exitCode)
    }

    internal fun worse(
        a: Int,
        b: Int,
    ): Int =
        when {
            a == ImportResult.EXIT_FAILED || b == ImportResult.EXIT_FAILED -> ImportResult.EXIT_FAILED
            else -> maxOf(a, b)
        }

    /**
     * The command's context: no web server, no banner, and a pool of two connections next to the
     * running web app. Arguments and system properties still win over these defaults.
     */
    internal fun start(args: Array<String>): ConfigurableApplicationContext =
        SpringApplicationBuilder(MolluArchiveApplication::class.java)
            .web(WebApplicationType.NONE)
            .bannerMode(Banner.Mode.OFF)
            .properties("spring.datasource.hikari.maximum-pool-size=$POOL_SIZE")
            .run(*args)

    const val POOL_SIZE = 2
}
