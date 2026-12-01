package mollu.archive.basedata.images

import mollu.archive.assets.TestWebp
import org.junit.jupiter.api.Test
import org.springframework.util.unit.DataSize
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The checks a copied icon must pass (plan step 4, section 14, test 2). No database. */
class ImageCheckTest {
    @Test
    fun `the content type is image webp, parameters ignored`() {
        for (type in listOf("image/webp", "IMAGE/WEBP", "image/webp; charset=binary", "image/webp;q=1")) {
            assertTrue(ImageCheck.isWebpContentType(type), type)
        }
        for (type in listOf(
            null,
            "",
            "text/html",
            "text/html; charset=utf-8",
            "image/png",
            "image/*",
            "*/*",
            "webp",
            ";;",
        )) {
            assertFalse(ImageCheck.isWebpContentType(type), type)
        }
    }

    @Test
    fun `the signature is RIFF, a size, WEBP`() {
        val webp = TestWebp.bytes(91001)
        assertTrue(ImageCheck.hasWebpSignature(webp))
        assertTrue(ImageCheck.hasWebpSignature("RIFF\u0000\u0000\u0000\u0000WEBP".toByteArray(Charsets.ISO_8859_1)))

        assertFalse(ImageCheck.hasWebpSignature(ByteArray(0)))
        assertFalse(ImageCheck.hasWebpSignature(webp.copyOf(11)), "shorter than 12 bytes")
        assertFalse(ImageCheck.hasWebpSignature("<!doctype html><title>SchaleDB</title>".toByteArray()))
        assertFalse(ImageCheck.hasWebpSignature("RIFF\u0000\u0000\u0000\u0000WAVE".toByteArray(Charsets.ISO_8859_1)))
        assertFalse(
            ImageCheck.hasWebpSignature("\u0089PNG\r\n\u001a\n\u0000\u0000\u0000\r".toByteArray(Charsets.ISO_8859_1)),
        )
    }

    @Test
    fun `the size limit comes before the signature`() {
        val webp = TestWebp.bytes(91001)

        assertNull(ImageCheck.check(webp, DataSize.ofBytes(webp.size.toLong())), "exactly the limit is fine")
        assertEquals(StudentIconFailureReason.TOO_LARGE, ImageCheck.check(webp, DataSize.ofBytes(webp.size - 1L)))
        assertEquals(
            StudentIconFailureReason.BAD_SIGNATURE,
            ImageCheck.check("not a picture".toByteArray(), DataSize.ofKilobytes(1)),
        )
        assertEquals(StudentIconFailureReason.TOO_LARGE, ImageCheck.check(ByteArray(2048), DataSize.ofKilobytes(1)))
    }

    @Test
    fun `block signals are exactly 403-429-5xx, timeouts and connection errors`() {
        assertEquals(
            setOf(
                StudentIconFailureReason.HTTP_BLOCKED,
                StudentIconFailureReason.TIMEOUT,
                StudentIconFailureReason.IO_ERROR,
            ),
            StudentIconFailureReason.entries.filter { it.isBlockSignal }.toSet(),
        )
        assertEquals(
            listOf(
                "httpBlocked",
                "timeout",
                "ioError",
                "httpStatus",
                "notWebp",
                "notPng",
                "badSignature",
                "tooLarge",
                "sourceNotAllowed",
                "fileMissing",
                "ambiguousFile",
                "sourceChanged",
                "contentMismatch",
            ),
            StudentIconFailureReason.entries.map { it.code },
        )
    }
}
