package mollu.archive.assets

import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.isDirectory
import kotlin.io.path.isRegularFile
import kotlin.io.path.listDirectoryEntries
import kotlin.io.path.name
import kotlin.io.path.readBytes
import kotlin.io.path.writeBytes
import kotlin.system.exitProcess

/**
 * Converts the event page's currency pictures on this PC (`mollu currency-webp <folder> <out folder>`;
 * banner WebP plan 6.2). They have fixed keys (`items/currency/<item ID>.webp`,
 * [AssetPrefixes.ITEM_CURRENCY]) with no row and no pin, and are uploaded by hand before the release that reads `.webp`
 * (operations docs). Each `<item ID>.png` at the top of the folder must be a PNG with a whole chunk
 * list and becomes `<item ID>.webp` in the out folder at the small icons' setting
 * ([EventMainPicture.icon], as design picked). A bad file, another `.png` name in any case (`80002.PNG`,
 * `080002.png`), a folder without such a file or a WebP already in the out folder stops before anything is
 * written: an uploaded key is never replaced quietly. Other files are not read. No store, no network and no database.
 */
object EventCurrencyConvert {
    private val NAME = Regex("[1-9][0-9]{0,9}\\.png")

    fun run(
        source: Path,
        out: Path,
        print: (String) -> Unit = ::println,
    ): Int {
        val files =
            source
                .listDirectoryEntries()
                .filter { it.isRegularFile() && it.name.endsWith(".png", ignoreCase = true) }
                .sortedBy { it.name }
        files.firstOrNull { !NAME.matches(it.name) }?.let {
            print("Event currency convert failed: $it is not named <item ID>.png")
            return PictureUpload.EXIT_FAILED
        }
        if (files.isEmpty()) {
            print("Event currency convert failed: no <item ID>.png in $source")
            return PictureUpload.EXIT_FAILED
        }
        val converted =
            files.map { file ->
                val target = out.resolve(file.name.removeSuffix(".png") + ".webp")
                if (target.exists()) {
                    print("Event currency convert failed: $target is already there")
                    return PictureUpload.EXIT_FAILED
                }
                val bytes = file.readBytes()
                val problem = PngChunks.problem(bytes)
                if (problem != null) {
                    print("Event currency convert failed: $file $problem")
                    return PictureUpload.EXIT_FAILED
                }
                try {
                    target to EventMainPicture.icon(bytes)
                } catch (e: IOException) {
                    print("Event currency convert failed: $file cannot be converted: ${e.message}")
                    return PictureUpload.EXIT_FAILED
                }
            }
        Files.createDirectories(out)
        for ((target, webp) in converted) target.writeBytes(webp)
        print("Event currency convert finished: ${converted.size} WebP files in $out")
        return PictureUpload.EXIT_OK
    }
}

/**
 * `java -cp … mollu.archive.assets.EventCurrencyConvertKt --source=<folder> --out=<folder>`, through
 * `mollu currency-webp <folder> <out folder>`.
 */
fun main(args: Array<String>) {
    val options = PictureUpload.options(args)
    val source = options["source"]?.takeIf { it.isNotBlank() }
    val out = options["out"]?.takeIf { it.isNotBlank() }
    if (options.keys - setOf("source", "out") != emptySet<String>() || source == null || out == null) {
        System.err.println("Usage: --source=<local folder with <item ID>.png files> --out=<local folder for the WebPs>")
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    val folder = PictureUpload.folderOf(source)
    if (!folder.isDirectory()) {
        System.err.println("Event currency convert failed: no folder $folder")
        exitProcess(PictureUpload.EXIT_FAILED)
    }
    exitProcess(EventCurrencyConvert.run(folder, PictureUpload.folderOf(out)))
}
