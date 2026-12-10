package mollu.archive.assets

/**
 * A general asset store (plan step 4, section 3): the images the site shows, kept by key. Kinds
 * of assets are told apart by the key prefix ([AssetPrefixes]); the store itself knows no kind.
 * Development and tests use a local folder ([LocalFolderAssetStore]); production uses a private
 * S3 bucket behind CloudFront ([S3AssetStore]).
 *
 * **Keys are immutable.** Every key carries a hash of its content, and once a key is written its
 * content never changes: [put] stores every key with a one-year `immutable` cache header and the
 * CDN keeps it as long, so a browser or an edge would show the old content for a year. Writing a
 * key again with other content breaks this contract. The only allowed rewrite is repairing a
 * damaged object with the content its hash names.
 *
 * Every method checks its key or prefix with [AssetKeys] first. A storage failure (an I/O error,
 * or for S3 a 403, a 5xx or a connection error) is an [AssetStoreException]: the store is likely
 * blocked for every following key as well, so callers fail the whole run on it.
 */
interface AssetStore {
    /** The keys under [prefix] (for example `students/icon/`), in key order. `""` lists every key. */
    fun list(prefix: String): List<String>

    /** The content of [key], or null when there is no such object. */
    fun read(key: String): ByteArray?

    /**
     * Stores [bytes] under [key], with the immutable cache header. [contentType] must be one the
     * key's prefix allows ([AssetPrefixes]); anything else is refused, so that no HTML or SVG goes
     * out from the asset host. A store that sends the bytes over a network sends their SHA-256 for
     * the far end to check; the local folder writes a temporary file and moves it into place. No
     * object metadata is sent: CloudFront would show it to every visitor.
     */
    fun put(
        key: String,
        bytes: ByteArray,
        contentType: String,
    )

    /** Removes [key]. No error when there is no such object. */
    fun delete(key: String)

    /**
     * Whether the store says no copy may run. Only the local folder has such a mark (its `STOP`
     * file); S3 always answers false. The first fence is the takedown flag in the database
     * (`operation_flags`); in production the second fence is the locked systemd unit.
     */
    fun isStopped(): Boolean

    /**
     * Throws [AssetStoreException] when nothing can be written under [prefix]. Called before any
     * download, so that a wrong folder, bucket or permission shows before the first request.
     */
    fun checkWritable(prefix: String)
}

/** The store refused a call or could not do it. A copy run that meets one fails (exit code 1). */
class AssetStoreException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
