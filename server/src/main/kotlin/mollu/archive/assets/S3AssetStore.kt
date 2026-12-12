package mollu.archive.assets

import software.amazon.awssdk.auth.credentials.AwsCredentialsProvider
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation
import software.amazon.awssdk.core.exception.SdkException
import software.amazon.awssdk.core.sync.RequestBody
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient
import software.amazon.awssdk.regions.Region
import software.amazon.awssdk.services.s3.S3Client
import software.amazon.awssdk.services.s3.S3Configuration
import software.amazon.awssdk.services.s3.model.S3Exception
import java.net.URI
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.HexFormat

/**
 * The asset store in a private S3 bucket, for production (plan step 4, sections 3 and 9). Visitors
 * get the objects through CloudFront; this store only writes, reads, lists and deletes them. It is
 * opened by the copy commands, the card picture worker and clean-card-pictures only
 * ([AssetStores.open]); the web app never creates an S3 client.
 *
 * - [put] sends `Content-Type`, `Cache-Control: public, max-age=31536000, immutable` (a day for
 *   card pictures, [cacheControlOf]) and the SHA-256 of the bytes (`x-amz-checksum-sha256`); S3
 *   computes it again and refuses a mismatch.
 * - [read] decides "missing" by the status code 404, not by the exception type: without an error
 *   body the SDK throws a plain [S3Exception]. A 403 is a store error.
 * - [delete] leaves a delete marker in the versioned bucket. The server may not remove old
 *   versions; a takedown does that by hand (plan section 8).
 * - [isStopped] is always false: the second fence in production is the locked systemd unit.
 * - [checkWritable] writes an empty `_probe-<random>` object under the prefix and deletes it. The
 *   name fits no student icon, so pruning never touches one that is left behind.
 *
 * Every SDK failure (a 403, a 5xx, a connection error, missing credentials) becomes an
 * [AssetStoreException].
 */
class S3AssetStore(
    private val client: S3Client,
    private val bucket: String,
) : AssetStore,
    AutoCloseable {
    override fun list(prefix: String): List<String> {
        AssetKeys.checkPrefix(prefix)
        return call("list $prefix") {
            client
                .listObjectsV2Paginator { it.bucket(bucket).prefix(prefix) }
                .contents()
                .map { it.key() }
                .filter { AssetKeys.isValidKey(it) && it.startsWith(prefix) }
                .sorted()
        }
    }

    override fun listWithTimes(prefix: String): List<ListedKey> {
        AssetKeys.checkPrefix(prefix)
        return call("list $prefix") {
            client
                .listObjectsV2Paginator { it.bucket(bucket).prefix(prefix) }
                .contents()
                .filter { AssetKeys.isValidKey(it.key()) && it.key().startsWith(prefix) }
                .map { ListedKey(it.key(), it.lastModified()) }
                .sortedBy { it.key }
        }
    }

    override fun read(key: String): ByteArray? {
        AssetKeys.checkKey(key)
        return call("read $key") {
            try {
                client.getObjectAsBytes { it.bucket(bucket).key(key) }.asByteArray()
            } catch (e: S3Exception) {
                if (e.statusCode() == NOT_FOUND) null else throw e
            }
        }
    }

    override fun put(
        key: String,
        bytes: ByteArray,
        contentType: String,
    ) {
        AssetKeys.checkKey(key)
        AssetPrefixes.checkContentType(key, contentType)
        val checksum = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes))
        call("put $key") {
            client.putObject(
                {
                    it
                        .bucket(bucket)
                        .key(key)
                        .contentType(contentType)
                        .cacheControl(cacheControlOf(key))
                        .checksumSHA256(checksum)
                },
                RequestBody.fromBytes(bytes),
            )
        }
    }

    override fun delete(key: String) {
        AssetKeys.checkKey(key)
        call("delete $key") { client.deleteObject { it.bucket(bucket).key(key) } }
    }

    override fun isStopped(): Boolean = false

    override fun checkWritable(prefix: String) {
        AssetKeys.checkPrefix(prefix)
        val probe = "$prefix$PROBE${HexFormat.of().formatHex(ByteArray(PROBE_BYTES).also(random::nextBytes))}"
        call("write $probe") {
            client.putObject(
                {
                    it
                        .bucket(bucket)
                        .key(probe)
                        .contentType(PROBE_TYPE)
                        .cacheControl(PROBE_CACHE_CONTROL)
                },
                RequestBody.empty(),
            )
            client.deleteObject { it.bucket(bucket).key(probe) }
        }
    }

    override fun close() = client.close()

    override fun toString(): String = "S3 bucket $bucket"

    private fun <T> call(
        what: String,
        action: () -> T,
    ): T =
        try {
            action()
        } catch (e: S3Exception) {
            val details = e.awsErrorDetails()
            val error = listOfNotNull(details?.errorCode(), details?.errorMessage()).joinToString(": ")
            throw AssetStoreException(
                "cannot $what in $this: HTTP ${e.statusCode()}${if (error.isEmpty()) "" else " $error"}".let(::oneLine),
                e,
            )
        } catch (e: SdkException) {
            throw AssetStoreException("cannot $what in $this: ${e.javaClass.simpleName}: ${oneLine(e.message)}", e)
        }

    companion object {
        /** Every object is named by its content (see [AssetStore]), so browsers and the CDN keep it a year. */
        const val CACHE_CONTROL = "public, max-age=31536000, immutable"

        /**
         * The card pictures (card pictures plan 3.3): random keys, never rewritten, but a removed
         * picture must leave browsers within a day, so one day and no `immutable`.
         */
        const val CARD_PICTURE_CACHE_CONTROL = "public, max-age=86400"

        /** The cache header [put] sends for [key]: by its prefix. */
        fun cacheControlOf(key: String): String =
            if (key.startsWith(AssetPrefixes.USER_CARD_PICTURES)) CARD_PICTURE_CACHE_CONTROL else CACHE_CONTROL

        /** The name start of [checkWritable]'s probe objects. */
        const val PROBE = "_probe-"

        private const val PROBE_BYTES = 8
        private const val PROBE_TYPE = "application/octet-stream"
        private const val PROBE_CACHE_CONTROL = "no-store"
        private const val NOT_FOUND = 404
        private const val MAX_MESSAGE = 300

        private val random = SecureRandom()

        /**
         * The store of an `s3://` setting, with the client production uses. Nothing is sent until
         * the first call, so missing credentials or a wrong bucket show at [checkWritable].
         * [credentials] is for tests; production takes the SDK's default chain (the instance role).
         */
        fun open(
            properties: AssetsProperties,
            credentials: AwsCredentialsProvider? = null,
        ): S3AssetStore {
            val bucket = checkNotNull(properties.s3Bucket) { "not an s3:// store: ${properties.storeRoot}" }
            return try {
                S3AssetStore(client(properties.s3, credentials), bucket)
            } catch (e: SdkException) {
                throw AssetStoreException("cannot open S3 bucket $bucket: ${oneLine(e.message)}", e)
            } catch (e: IllegalArgumentException) {
                // A setting the SDK refuses, such as a blank region.
                throw AssetStoreException("cannot open S3 bucket $bucket: ${oneLine(e.message)}", e)
            }
        }

        /**
         * The S3 client (plan step 4, section 9):
         * - the URLConnection HTTP client, named here, so that the SDK does not pick one itself;
         * - checksums only where an operation requires them; [put] sends its own SHA-256;
         * - chunked encoding off. Over `http://` (the test's fake S3) the SDK always signs the body,
         *   and with chunked encoding on it would send `aws-chunked` instead of the bytes. With it
         *   off, both production (`UNSIGNED-PAYLOAD` over https) and tests send the plain bytes;
         * - with an endpoint (tests only), path-style addresses: `http://localhost:…/<bucket>/<key>`.
         *   The SDK goes path-style by itself only for an IP endpoint; a name needs this setting.
         */
        fun client(
            s3: AssetsProperties.S3,
            credentials: AwsCredentialsProvider?,
        ): S3Client {
            val endpoint = s3.endpoint?.takeIf { it.isNotBlank() }
            val builder =
                S3Client
                    .builder()
                    .region(Region.of(s3.region))
                    .httpClientBuilder(
                        UrlConnectionHttpClient
                            .builder()
                            .connectionTimeout(s3.connectTimeout)
                            .socketTimeout(s3.socketTimeout),
                    ).requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
                    .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED)
                    .serviceConfiguration(
                        S3Configuration
                            .builder()
                            .chunkedEncodingEnabled(false)
                            .apply { if (endpoint != null) pathStyleAccessEnabled(true) }
                            .build(),
                    )
            if (endpoint != null) builder.endpointOverride(URI(endpoint))
            if (credentials != null) builder.credentialsProvider(credentials)
            return builder.build()
        }

        private fun oneLine(text: String?): String = text.orEmpty().replace(Regex("\\s*\\R\\s*"), " ").take(MAX_MESSAGE)
    }
}
