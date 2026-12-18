package mollu.archive.security

import jakarta.servlet.FilterChain
import jakarta.servlet.ReadListener
import jakarta.servlet.ServletInputStream
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletRequestWrapper
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher
import org.springframework.security.web.util.matcher.RequestMatcher
import org.springframework.web.filter.OncePerRequestFilter
import tools.jackson.core.JacksonException
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.node.ObjectNode
import java.io.BufferedReader
import java.io.ByteArrayInputStream
import java.io.InputStreamReader
import java.util.Collections
import java.util.Enumeration

/**
 * The passkey's name (spec 8), checked before the framework's `POST /webauthn/register` stores it:
 * the framework takes the `label` as it comes. The rule is the screen's (`PasskeySection`): white
 * space at both ends dropped, then 1 to [MAX_LENGTH] characters, and no control character. A name
 * that breaks it is 400 problem+json [CODE]; a good one goes on trimmed. A body over [MAX_BODY_BYTES]
 * is 413 [TOO_LARGE_CODE], and no more than that is read.
 *
 * The framework must read exactly what was checked:
 *
 * - the request is matched as the rules and the registration filter match it (the decoded path),
 *   so `/webauthn/regist%65r` is checked too;
 * - the body goes on as UTF-8 JSON, and the request says so (`Content-Type`, the character
 *   encoding, the length), whatever charset the sender named: the framework's converter follows the
 *   header's charset, and would otherwise read other characters than the ones checked here.
 *
 * A body that is not a JSON object with a `publicKey` object goes on as it is, now said to be UTF-8:
 * the framework refuses it with its own 400. It runs after the CSRF filter and the rules, so a
 * request without the token is still 403 `csrf`, and a visitor's is still turned away first. Not a
 * `@Component`: Boot would register it a second time as a servlet filter.
 */
class PasskeyLabelFilter : OncePerRequestFilter() {
    private val registration: RequestMatcher = PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, PATH)

    override fun shouldNotFilter(request: HttpServletRequest): Boolean = !registration.matches(request)

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        val body =
            if (request.contentLengthLong > MAX_BODY_BYTES) {
                null
            } else {
                request.inputStream.readNBytes(MAX_BODY_BYTES + 1).takeIf { it.size <= MAX_BODY_BYTES }
            }
        if (body == null) {
            SecurityProblems.write(
                response,
                HttpStatus.CONTENT_TOO_LARGE,
                TOO_LARGE_CODE,
                "The registration is over 64 KiB.",
            )
            return
        }
        val tree =
            try {
                json.readTree(body)
            } catch (_: JacksonException) {
                null
            }
        val publicKey = tree?.get("publicKey") as? ObjectNode
        if (publicKey == null) {
            filterChain.doFilter(Utf8JsonRequest(request, body), response)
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
        filterChain.doFilter(Utf8JsonRequest(request, json.writeValueAsBytes(tree)), response)
    }

    /** The body read once, handed on to the framework's filter as UTF-8 JSON. */
    private class Utf8JsonRequest(
        request: HttpServletRequest,
        private val body: ByteArray,
    ) : HttpServletRequestWrapper(request) {
        override fun getContentType(): String = CONTENT_TYPE

        override fun getCharacterEncoding(): String = Charsets.UTF_8.name()

        override fun setCharacterEncoding(encoding: String?) = Unit

        override fun getContentLength(): Int = body.size

        override fun getContentLengthLong(): Long = body.size.toLong()

        override fun getHeader(name: String): String? =
            when {
                name.equals(HttpHeaders.CONTENT_TYPE, ignoreCase = true) -> CONTENT_TYPE
                name.equals(HttpHeaders.CONTENT_LENGTH, ignoreCase = true) -> body.size.toString()
                else -> super.getHeader(name)
            }

        override fun getHeaders(name: String): Enumeration<String> =
            when {
                name.equals(HttpHeaders.CONTENT_TYPE, ignoreCase = true) ||
                    name.equals(HttpHeaders.CONTENT_LENGTH, ignoreCase = true) -> {
                    Collections.enumeration(listOf(getHeader(name)))
                }

                else -> {
                    super.getHeaders(name)
                }
            }

        override fun getHeaderNames(): Enumeration<String> {
            val names =
                Collections.list(super.getHeaderNames()).filterNot {
                    it.equals(HttpHeaders.CONTENT_TYPE, ignoreCase = true) ||
                        it.equals(HttpHeaders.CONTENT_LENGTH, ignoreCase = true)
                }
            return Collections.enumeration(names + listOf(HttpHeaders.CONTENT_TYPE, HttpHeaders.CONTENT_LENGTH))
        }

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

        private companion object {
            const val CONTENT_TYPE = "application/json;charset=UTF-8"
        }
    }

    companion object {
        const val PATH = "/webauthn/register"
        const val CODE = "invalidPasskeyLabel"
        const val TOO_LARGE_CODE = "passkeyTooLarge"

        /**
         * A real registration is a few KiB: the attestation object with at most a short certificate
         * chain, and the client data, base64url-encoded. 64 KiB leaves ample room and keeps one
         * request from filling the heap.
         */
        const val MAX_BODY_BYTES = 64 * 1024

        /** In code points, as PostgreSQL counts a `varchar`; the screen counts the same (`textLength`). */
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
