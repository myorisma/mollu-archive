package mollu.archive.security

import jakarta.servlet.FilterChain
import jakarta.servlet.ReadListener
import jakarta.servlet.ServletInputStream
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletRequestWrapper
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.web.filter.OncePerRequestFilter
import tools.jackson.core.JacksonException
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.node.ObjectNode
import java.io.BufferedReader
import java.io.ByteArrayInputStream
import java.io.InputStreamReader

/**
 * The passkey's name (spec 8), checked before the framework's `POST /webauthn/register` stores it:
 * the framework takes the `label` as it comes. The rule is the screen's (`PasskeySection`): white
 * space at both ends dropped, then 1 to [MAX_LENGTH] characters, and no control character. A name
 * that breaks it is 400 problem+json [CODE]; a good one goes on trimmed.
 *
 * A body that is not a JSON object with a `publicKey` object goes on as it is: the framework
 * refuses it with its own 400. It runs after the CSRF filter and the rules, so a request without the
 * token is still 403 `csrf`, and a visitor's is still turned away first. Not a `@Component`: Boot would register it a second time as a servlet filter.
 */
class PasskeyLabelFilter : OncePerRequestFilter() {
    override fun shouldNotFilter(request: HttpServletRequest): Boolean =
        request.method != HttpMethod.POST.name() || request.requestURI.removePrefix(request.contextPath) != PATH

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        val body = request.inputStream.readAllBytes()
        val tree =
            try {
                json.readTree(body)
            } catch (_: JacksonException) {
                null
            }
        val publicKey = tree?.get("publicKey") as? ObjectNode
        if (publicKey == null) {
            filterChain.doFilter(CachedBodyRequest(request, body), response)
            return
        }
        val label =
            publicKey
                .get("label")
                ?.takeIf { it.isString }
                ?.asString()
                ?.let(::parse)
        if (label == null) {
            SecurityProblems.write(response, HttpStatus.BAD_REQUEST, CODE, "The passkey name breaks the rules.")
            return
        }
        publicKey.put("label", label)
        filterChain.doFilter(CachedBodyRequest(request, json.writeValueAsBytes(tree)), response)
    }

    /** The body read once, handed on to the framework's filter. */
    private class CachedBodyRequest(
        request: HttpServletRequest,
        private val body: ByteArray,
    ) : HttpServletRequestWrapper(request) {
        override fun getContentLength(): Int = body.size

        override fun getContentLengthLong(): Long = body.size.toLong()

        override fun getInputStream(): ServletInputStream {
            val bytes = ByteArrayInputStream(body)
            return object : ServletInputStream() {
                override fun read(): Int = bytes.read()

                override fun read(
                    b: ByteArray,
                    off: Int,
                    len: Int,
                ): Int = bytes.read(b, off, len)

                override fun isFinished(): Boolean = bytes.available() == 0

                override fun isReady(): Boolean = true

                override fun setReadListener(listener: ReadListener?) = throw UnsupportedOperationException()
            }
        }

        override fun getReader(): BufferedReader = BufferedReader(InputStreamReader(inputStream, Charsets.UTF_8))
    }

    companion object {
        const val PATH = "/webauthn/register"
        const val CODE = "invalidPasskeyLabel"

        /** In code points, as PostgreSQL counts a `varchar`; the screen's `maxLength` counts no fewer. */
        const val MAX_LENGTH = 40

        private val json: JsonMapper = JsonMapper.builder().build()

        /** The name to store, or null when it breaks the rule. */
        fun parse(label: String): String? {
            val name = label.trim()
            val length = name.codePointCount(0, name.length)
            if (length !in 1..MAX_LENGTH) return null
            if (name.codePoints().anyMatch { Character.getType(it) == Character.CONTROL.toInt() }) return null
            return name
        }
    }
}
