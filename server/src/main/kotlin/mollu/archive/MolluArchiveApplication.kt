package mollu.archive

import mollu.archive.basedata.BaseDataCli
import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import kotlin.system.exitProcess

@SpringBootApplication
class MolluArchiveApplication

/**
 * A first argument that names a base data command (`import-base-data`, `copy-student-icons`,
 * `copy-student-art`, `fill-class-images`, `fill-ui-sprites`, `fill-boss-banners`, `fill-boss-insane`,
 * `fill-boss-lobby-bg`, `fill-event-banners`, `fill-event-enter`, `fill-event-main`, `fill-event-logo`, `fill-event-key-art`,
 * `fill-story-main-chapter`,
 * `fill-raid-pictures`, `fill-detail-pictures`, `fill-portrait-boxes`, `card-picture-worker`, `clean-card-pictures`, `fetch-official-pictures`, `upload-official-pictures`; see
 * [mollu.archive.basedata.BaseDataCommand]) runs that command and exits with its code. Anything else
 * starts the web app, which must not call `exitProcess`: `runApplication` returns right after
 * start-up and the JVM would end with the server.
 */
fun main(args: Array<String>) {
    val command = BaseDataCli.parse(args)
    if (command == null) {
        runApplication<MolluArchiveApplication>(*args)
    } else {
        exitProcess(BaseDataCli.run(command, args.drop(1).toTypedArray()))
    }
}
