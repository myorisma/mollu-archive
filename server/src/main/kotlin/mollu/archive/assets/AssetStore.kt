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
     * the far end to check; the local folder writes a temporary file and moves it into place.
     */
    fun put(
        key: String,
        bytes: ByteArray,
        contentType: String,
    ) = put(key, bytes, contentType, emptyMap())

    /**
     * [put] with [metadata]: short notes kept with the object, such as the version of the tool that
     * wrote it (S3 user metadata, `x-amz-meta-<name>`). Names and values must pass
     * [AssetMetadata.check]. Writing a key again replaces its metadata, so give the same notes.
     * CloudFront may send S3 user metadata to visitors as `x-amz-meta-*` response headers, so put
     * nothing here that should stay private.
     */
    fun put(
        key: String,
        bytes: ByteArray,
        contentType: String,
        metadata: Map<String, String>,
    )

    /** The metadata [put] kept with [key] (empty when none), or null when there is no such object. */
    fun metadata(key: String): Map<String, String>?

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

/** The rules for [AssetStore.put]'s metadata, the same for every store. */
object AssetMetadata {
    private val NAME = Regex("[a-z][a-z0-9-]{0,39}")
    private val VALUE = Regex("[\\x20-\\x7E]{1,500}")
    private const val MAX_ENTRIES = 8

    /** Throws [AssetStoreException] unless every name is lowercase `a-z0-9-` and every value printable ASCII. */
    fun check(metadata: Map<String, String>) {
        if (metadata.size > MAX_ENTRIES) throw AssetStoreException("at most $MAX_ENTRIES metadata entries")
        for ((name, value) in metadata) {
            if (!NAME.matches(name)) throw AssetStoreException("bad metadata name \"${name.take(NAME_QUOTED)}\"")
            if (!VALUE.matches(value)) throw AssetStoreException("bad metadata value for $name")
        }
    }

    private const val NAME_QUOTED = 50
}

/** The store refused a call or could not do it. A copy run that meets one fails (exit code 1). */
class AssetStoreException(
    message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)
