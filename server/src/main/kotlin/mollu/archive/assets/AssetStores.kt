package mollu.archive.assets

import org.springframework.util.ResourceUtils
import java.io.FileNotFoundException
import java.nio.file.Path

/**
 * Opens the store named by `mollu.assets.store` when a copy runs, not when the beans are wired
 * (like `SchaleDbSources` of step 3). Only the copy commands call this, so the web app never
 * creates a store client and never loads the AWS SDK.
 *
 * - `file:<folder>`: [LocalFolderAssetStore]
 * - `s3://<bucket>/`: [S3AssetStore], with the SDK's default credentials (the instance role)
 */
object AssetStores {
    fun open(properties: AssetsProperties): AssetStore =
        when {
            properties.isLocal -> LocalFolderAssetStore(localFolder(properties.storeRoot))
            else -> S3AssetStore.open(properties)
        }

    /**
     * The folder of a `file:` location, read the way Spring reads a resource location: relative to
     * the working directory unless absolute. The web app serves the same location, so both
     * sides mean the same folder.
     */
    fun localFolder(location: String): Path =
        try {
            ResourceUtils.getFile(location).toPath()
        } catch (e: FileNotFoundException) {
            throw AssetStoreException("\"$location\" is not a folder on this machine: ${e.message}", e)
        }
}
