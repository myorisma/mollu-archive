package mollu.archive.picture

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.AssetStore
import mollu.archive.assets.AssetStoreException
import mollu.archive.assets.ListedKey
import java.time.Instant
import java.util.concurrent.ConcurrentSkipListMap
import java.util.concurrent.CopyOnWriteArrayList

/**
 * An asset store in memory for the worker and cleanup tests: the S3 store's role without a network.
 * Keys and types are checked as the real stores check them. [failing] makes every call a store
 * error, with the key in the message as the real stores put it.
 */
class MemoryAssetStore : AssetStore {
    class Stored(
        val bytes: ByteArray,
        val contentType: String,
        val modified: Instant,
    )

    val objects = ConcurrentSkipListMap<String, Stored>()

    @Volatile
    var failing = false

    /** Places an object as if written at [modified]. */
    fun seed(
        key: String,
        bytes: ByteArray,
        modified: Instant = Instant.now(),
        contentType: String = "image/webp",
    ) {
        objects[key] = Stored(bytes, contentType, modified)
    }

    override fun list(prefix: String): List<String> = listWithTimes(prefix).map { it.key }

    override fun listWithTimes(prefix: String): List<ListedKey> {
        AssetKeys.checkPrefix(prefix)
        fail("list $prefix")
        return objects.filterKeys { it.startsWith(prefix) }.map { (key, stored) -> ListedKey(key, stored.modified) }
    }

    override fun read(key: String): ByteArray? {
        AssetKeys.checkKey(key)
        fail("read $key")
        return objects[key]?.bytes
    }

    override fun put(
        key: String,
        bytes: ByteArray,
        contentType: String,
    ) {
        AssetKeys.checkKey(key)
        AssetPrefixes.checkContentType(key, contentType)
        fail("put $key")
        objects[key] = Stored(bytes.copyOf(), contentType, Instant.now())
    }

    override fun delete(key: String) {
        AssetKeys.checkKey(key)
        fail("delete $key")
        objects.remove(key)
    }

    override fun isStopped(): Boolean = false

    override fun checkWritable(prefix: String) = fail("write $prefix")

    private fun fail(what: String) {
        if (failing) throw AssetStoreException("cannot $what in memory: HTTP 503 SlowDown")
    }
}

/** A CDN that records what it is asked to invalidate. [failing] makes every call fail. */
class RecordingCdn : CdnInvalidator {
    val calls = CopyOnWriteArrayList<List<String>>()

    @Volatile
    var failing = false

    override fun invalidate(paths: List<String>) {
        if (failing) throw IllegalStateException("CDN refused ${paths.joinToString()}")
        calls += paths
    }
}
