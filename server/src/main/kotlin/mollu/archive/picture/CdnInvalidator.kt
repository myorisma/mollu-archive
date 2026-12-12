package mollu.archive.picture

import mollu.archive.assets.AssetsProperties
import software.amazon.awssdk.core.exception.SdkException
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient
import software.amazon.awssdk.regions.Region
import software.amazon.awssdk.services.cloudfront.CloudFrontClient
import java.security.SecureRandom
import java.util.HexFormat

/**
 * Drops paths from the CDN's caches (card pictures plan 3.4): the two paths of a removed picture.
 * Production uses CloudFront ([CloudFrontInvalidator]), opened only by the card picture worker;
 * without a distribution (development, tests, or while Caddy serves the assets) nothing is sent.
 */
fun interface CdnInvalidator {
    /** Invalidates [paths], each starting with `/`. Throws when the CDN refuses or cannot be reached. */
    fun invalidate(paths: List<String>)

    companion object {
        /** No CDN in front of the store: nothing to invalidate. */
        val NONE = CdnInvalidator { }

        /**
         * The invalidator of `mollu.card-pictures.distribution-id`, or [NONE] without one. Called
         * when the worker runs, never when the beans are wired, so the web app loads no SDK.
         */
        fun open(
            properties: CardPicturesProperties,
            assets: AssetsProperties,
        ): CdnInvalidator =
            properties.distributionId
                ?.takeIf { it.isNotBlank() }
                ?.let { CloudFrontInvalidator(CloudFrontInvalidator.client(assets.s3), it) }
                ?: NONE
    }
}

/**
 * CloudFront invalidations on the asset distribution. One `CreateInvalidation` per call, with a
 * random caller reference, so a retried job sends a new request. An SDK failure becomes an
 * [IllegalStateException] whose message names the distribution and the error, never the paths.
 */
class CloudFrontInvalidator(
    private val client: CloudFrontClient,
    private val distributionId: String,
) : CdnInvalidator,
    AutoCloseable {
    override fun invalidate(paths: List<String>) {
        if (paths.isEmpty()) return
        val reference = HexFormat.of().formatHex(ByteArray(REFERENCE_BYTES).also(random::nextBytes))
        try {
            client.createInvalidation { request ->
                request.distributionId(distributionId).invalidationBatch { batch ->
                    batch.callerReference(reference).paths { it.quantity(paths.size).items(paths) }
                }
            }
        } catch (e: SdkException) {
            throw IllegalStateException(
                "CloudFront invalidation on $distributionId failed: ${e.javaClass.simpleName}",
                e,
            )
        }
    }

    override fun close() = client.close()

    companion object {
        private const val REFERENCE_BYTES = 16
        private val random = SecureRandom()

        /**
         * The client: CloudFront is a global service (`aws-global`), the URLConnection HTTP client
         * with the asset store's timeouts, the SDK's default credentials (the instance role).
         */
        fun client(s3: AssetsProperties.S3): CloudFrontClient =
            CloudFrontClient
                .builder()
                .region(Region.AWS_GLOBAL)
                .httpClientBuilder(
                    UrlConnectionHttpClient
                        .builder()
                        .connectionTimeout(s3.connectTimeout)
                        .socketTimeout(s3.socketTimeout),
                ).build()
    }
}
