package mollu.archive.web

import jakarta.servlet.http.HttpServletRequest
import org.springframework.core.io.Resource
import org.springframework.web.servlet.resource.ResourceTransformer
import org.springframework.web.servlet.resource.ResourceTransformerChain
import org.springframework.web.servlet.resource.TransformedResource
import org.springframework.web.util.HtmlUtils

/** The head of an open page (plan 2026-12-31-search-opening, section 4), set by [NoIndexFilter]. */
data class ScreenHead(
    val title: String,
    val description: String,
    /** The page's address without its query and closing slash, on the site's public address. */
    val canonical: String,
) {
    companion object {
        /** The request attribute that carries it to [ScreenHeadTransformer]. */
        val ATTRIBUTE: String = ScreenHead::class.java.name

        /** The site's fixed public address, as the `og:` tags of `index.html` write it. */
        const val SITE_URL = "https://mollu-archive.app"
    }
}

/**
 * Fills an open page's title, description and canonical link into `index.html`. Every value is
 * escaped: tactic titles are written by members. The `og:` tags stay as they are: one card for
 * the whole service. Any other file, and a page with no head, goes out unchanged.
 */
class ScreenHeadTransformer : ResourceTransformer {
    override fun transform(
        request: HttpServletRequest,
        resource: Resource,
        transformerChain: ResourceTransformerChain,
    ): Resource {
        val head = request.getAttribute(ScreenHead.ATTRIBUTE) as? ScreenHead
        if (head == null || resource.filename != "index.html") return resource
        val html =
            resource.contentAsByteArray
                .toString(Charsets.UTF_8)
                .swap(TITLE, "<title>${escape(head.title)}</title>")
                .swap(DESCRIPTION, "<meta name=\"description\" content=\"${escape(head.description)}\"")
                .replaceFirst("</head>", "<link rel=\"canonical\" href=\"${escape(head.canonical)}\" />\n</head>")
        // Never 304 by the file's date: the head changes with the data, not with the file.
        return object : TransformedResource(resource, html.toByteArray(Charsets.UTF_8)) {
            override fun lastModified(): Long = -1
        }
    }

    private companion object {
        val TITLE = Regex("<title>[^<]*</title>")
        val DESCRIPTION = Regex("<meta name=\"description\" content=\"[^\"]*\"")

        fun escape(value: String): String = HtmlUtils.htmlEscape(value, Charsets.UTF_8.name())

        /** The first match of [regex] replaced by [value], taken as it is (no `$` groups). */
        fun String.swap(
            regex: Regex,
            value: String,
        ): String = regex.find(this)?.let { replaceRange(it.range, value) } ?: this
    }
}
