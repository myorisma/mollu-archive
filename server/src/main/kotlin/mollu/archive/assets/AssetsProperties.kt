package mollu.archive.assets

import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Configuration
import java.net.URI
import java.net.URISyntaxException
import java.time.Duration

/**
 * Settings of the asset store, `mollu.assets.*`, shared by every kind of asset (plan step 4,
 * section 9). The shape of each value is checked when the settings are bound: a wrong value stops
 * the application (web app or command) from starting. Whether the store can really be written is
 * seen when a copy runs ([AssetStore.checkWritable]).
 *
 * As environment variables (Spring's documented form: dots become `_`, dashes are dropped):
 * `MOLLU_ASSETS_STORE`, `MOLLU_ASSETS_BASEURL`.
 */
@ConfigurationProperties("mollu.assets")
data class AssetsProperties(
    /**
     * Where the assets live: `file:<folder>` (a [LocalFolderAssetStore], development and tests) or
     * `s3://<bucket>/` (production). Use [storeRoot], which always ends with `/`.
     */
    val store: String = "file:storage/assets/",
    /**
     * What goes before a key in an `imageUrl`. With a `file:` store exactly `/images/`, the path
     * the app serves the local folder under; with an `s3://` store the CDN's `https://` address.
     */
    val baseUrl: String = LOCAL_BASE_URL,
    val s3: S3 = S3(),
) {
    /**
     * The client of [S3AssetStore], `mollu.assets.s3.*`. Read only when a copy command opens an
     * `s3://` store; the web app binds these values but never builds a client from them.
     */
    data class S3(
        val region: String = "ap-northeast-2",
        /**
         * A fake S3 for tests (`http://localhost:…`), addressed path-style. Empty in production.
         * Only with an `s3://` store.
         */
        val endpoint: String? = null,
        /** Opening a connection to S3. */
        val connectTimeout: Duration = Duration.ofSeconds(10),
        /** Waiting for data on an open connection. */
        val socketTimeout: Duration = Duration.ofSeconds(30),
    )

    /**
     * [store] with a trailing `/`. A Spring resource location without it would read its last
     * segment as a file, so `file:/x` and `file:/x/` must mean the same folder.
     */
    val storeRoot: String = normalizeStore(store)

    /**
     * The address the screen loads an asset from: [baseUrl] plus the key (spec 8). The database
     * keeps the key only, so moving the CDN host is a settings change. Without a key (not copied
     * yet, or taken down) there is no address and the screen shows the name.
     */
    fun urlOf(key: String?): String? = key?.let { baseUrl + it }

    val isLocal: Boolean get() = storeRoot.startsWith(FILE)

    val isS3: Boolean get() = storeRoot.startsWith(S3_SCHEME)

    /** The bucket of an `s3://` store. */
    val s3Bucket: String? get() = if (isS3) storeRoot.removePrefix(S3_SCHEME).removeSuffix("/") else null

    init {
        checkBaseUrl()
        checkEndpoint()
    }

    private fun checkBaseUrl() {
        require(baseUrl.endsWith("/")) { "mollu.assets.base-url must end with /: \"${quote(baseUrl)}\"" }
        if (isLocal) {
            require(baseUrl == LOCAL_BASE_URL) {
                "mollu.assets.base-url must be $LOCAL_BASE_URL with a file: store (the app serves the folder " +
                    "there): \"${quote(baseUrl)}\""
            }
        } else {
            val uri = parse(baseUrl)
            require(
                uri != null && uri.scheme == "https" && !uri.host.isNullOrEmpty() &&
                    uri.rawQuery == null && uri.rawFragment == null && '?' !in baseUrl && '#' !in baseUrl,
            ) {
                "mollu.assets.base-url must be an absolute https:// address without query or fragment with an " +
                    "s3:// store: \"${quote(baseUrl)}\""
            }
        }
    }

    private fun checkEndpoint() {
        val endpoint = s3.endpoint?.takeIf { it.isNotBlank() } ?: return
        require(isS3) { "mollu.assets.s3.endpoint is only for an s3:// store" }
        val uri = parse(endpoint)
        require(uri != null && (uri.scheme == "http" || uri.scheme == "https") && !uri.host.isNullOrEmpty()) {
            "mollu.assets.s3.endpoint must be an http:// or https:// address: \"${quote(endpoint)}\""
        }
    }

    companion object {
        const val LOCAL_BASE_URL = "/images/"
        private const val FILE = "file:"
        private const val S3_SCHEME = "s3://"

        /** S3 bucket names: lowercase letters, digits, `.` and `-`, 3 to 63 characters. */
        private val BUCKET = Regex("^[a-z0-9.-]{3,63}$")

        private fun normalizeStore(value: String): String {
            val store = value.trim()
            val root = if (store.endsWith("/")) store else "$store/"
            when {
                root.startsWith(FILE) -> {
                    require(root.length > FILE.length + 1) { "mollu.assets.store file: needs a folder" }
                }

                root.startsWith(S3_SCHEME) -> {
                    val bucket = root.removePrefix(S3_SCHEME).removeSuffix("/")
                    require(BUCKET.matches(bucket)) {
                        "mollu.assets.store must be s3://<bucket>/ with a bucket name of lowercase letters, digits, " +
                            ". and - (3 to 63) and no path: \"${quote(value)}\""
                    }
                }

                else -> {
                    throw IllegalArgumentException(
                        "mollu.assets.store must be file:<folder> or s3://<bucket>/: \"${quote(value)}\"",
                    )
                }
            }
            return root
        }

        private fun parse(value: String): URI? =
            try {
                URI(value)
            } catch (_: URISyntaxException) {
                null
            }

        private fun quote(text: String): String = text.take(MAX_QUOTED)

        private const val MAX_QUOTED = 200
    }
}

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(AssetsProperties::class)
class AssetsConfiguration
