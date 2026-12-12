package mollu.archive.picture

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
    }
}
