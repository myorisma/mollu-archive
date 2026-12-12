package mollu.archive.assets

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider
import java.util.HexFormat
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The S3 store against a fake S3 on `localhost` ([FakeS3]): the shared contract, then what goes over
 * the wire (plan step 4, section 14, test 1, and I8). The client is the one production uses
 * ([S3AssetStore.client]: URLConnection, checksums only when required, chunked encoding off), with
 * the fake's endpoint (path-style) and fixed made-up credentials. Nothing reaches AWS.
 */
class S3AssetStoreTest : AssetStoreContract() {
    /** A new fake per test: JUnit makes a new instance of this class for every test. */
    private val fake = FakeS3()
    private val opened = mutableListOf<S3AssetStore>()

    private fun settings(endpoint: String? = fake.endpoint) =
        AssetsProperties(
            store = "s3://${fake.bucket}/",
            baseUrl = "https://assets.example.test/",
            s3 = AssetsProperties.S3(endpoint = endpoint),
        )

    private fun open(properties: AssetsProperties = settings()): S3AssetStore =
        S3AssetStore.open(properties, CREDENTIALS).also(opened::add)

    override fun newStore(): AssetStore = open()

    override fun seed(
        key: String,
        bytes: ByteArray,
    ) {
        fake.objects[key] = FakeS3.StoredObject(bytes, null, null)
    }

    @AfterEach
    fun closeAll() {
        opened.forEach { it.close() }
        fake.close()
    }

    private val icon = "students/icon/91001-0123456789ab.webp"

    @Test
    fun `a put sends the bytes as they are, with the type, the cache header and their SHA-256`() {
        val bytes = TestWebp.bytes(91001)

        store.put(icon, bytes, WEBP)

        val put = fake.requests("PUT").single()
        // Path-style: the bucket is in the path, not in the host. The endpoint is a name, not an
        // IP, so this is the store's path-style setting and not the SDK's rule for IP endpoints.
        assertEquals("/${fake.bucket}/$icon", put.path)
        assertEquals(fake.endpoint.removePrefix("http://"), put.headers["host"])
        assertEquals("image/webp", put.headers["content-type"])
        assertEquals("public, max-age=31536000, immutable", put.headers["cache-control"])
        // The checksum goes as a header (not a trailer) and S3 checks it against the bytes.
        assertEquals(FakeS3.sha256Base64(bytes), put.headers["x-amz-checksum-sha256"])
        assertNull(put.headers["x-amz-trailer"])
        // The plain bytes, not aws-chunked: chunked encoding is off (plan section 9).
        assertContentEquals(bytes, put.body)
        assertEquals(bytes.size.toString(), put.headers["content-length"])
        assertFalse("aws-chunked" in put.headers["content-encoding"].orEmpty(), put.headers.toString())
        assertNull(put.headers["x-amz-decoded-content-length"])
        assertEquals(HexFormat.of().formatHex(FakeS3.sha256(bytes)), put.headers["x-amz-content-sha256"])

        val stored = fake.objects.getValue(icon)
        assertEquals("image/webp", stored.contentType)
        assertEquals(S3AssetStore.CACHE_CONTROL, stored.cacheControl)
    }

    @Test
    fun `a card picture goes out with a one-day cache header, not the immutable year`() {
        val key = "${AssetPrefixes.USER_CARD_PICTURES}0123456789abcdef0123456789abcdef.webp"
        val thumb = "${AssetPrefixes.USER_CARD_PICTURES}thumb/0123456789abcdef0123456789abcdef.webp"

        store.put(key, TestWebp.bytes(1), WEBP)
        store.put(thumb, TestWebp.bytes(2), WEBP)

        assertEquals(
            listOf("public, max-age=86400", "public, max-age=86400"),
            fake.requests("PUT").map { it.headers["cache-control"] },
        )
        assertEquals(S3AssetStore.CARD_PICTURE_CACHE_CONTROL, fake.objects.getValue(key).cacheControl)
    }

    @Test
    fun `bytes that arrive damaged are refused by their checksum`() {
        fake.damageNextPut = true

        val error = assertThrows<AssetStoreException> { store.put(icon, TestWebp.bytes(91001), WEBP) }

        assertTrue("400" in error.message!! && "BadDigest" in error.message!!, error.message)
        assertEquals(1, fake.requests("PUT").size)
        assertTrue(fake.objects.isEmpty())
    }

    @Test
    fun `listing follows every page`() {
        val keys = (91001..91005).map { "students/icon/$it-0123456789ab.webp" }
        keys.reversed().forEachIndexed { i, key -> store.put(key, TestWebp.bytes(91001 + i), WEBP) }
        seed("errors/not-found.txt", "Not found".toByteArray())
        fake.requests.clear()

        assertEquals(keys, store.list(AssetPrefixes.STUDENT_ICON))

        // Two keys a page: three ListObjectsV2 calls, each with the prefix.
        val lists = fake.requests("GET")
        assertEquals(listOf(null, "2", "4"), lists.map { it.query["continuation-token"] })
        assertTrue(lists.all { it.query["list-type"] == "2" && it.query["prefix"] == AssetPrefixes.STUDENT_ICON })
    }

    @Test
    fun `a missing key is told by the status code, with or without an error body`() {
        assertNull(store.read(icon))

        fake.bareNotFound = true
        assertNull(store.read(icon))

        assertEquals(listOf("/${fake.bucket}/$icon", "/${fake.bucket}/$icon"), fake.requests("GET").map { it.path })
    }

    @Test
    fun `a forbidden bucket is a store error for every call`() {
        store.put(icon, TestWebp.bytes(91001), WEBP)
        fake.forbidden = true

        val calls =
            mapOf<String, () -> Unit>(
                "read" to { store.read(icon) },
                "put" to { store.put(icon, TestWebp.bytes(91001), WEBP) },
                "list" to { store.list(AssetPrefixes.STUDENT_ICON) },
                "delete" to { store.delete(icon) },
                "checkWritable" to { store.checkWritable(AssetPrefixes.STUDENT_ICON) },
            )
        for ((name, call) in calls) {
            val error = assertThrows<AssetStoreException>(name) { call() }
            assertTrue("403" in error.message!! && "AccessDenied" in error.message!!, error.message)
        }
        assertEquals(setOf(icon), fake.objects.keys)
    }

    @Test
    fun `a store that cannot be reached is a store error`() {
        val closed = FakeS3()
        closed.close()
        val store = open(settings(endpoint = closed.endpoint))

        val error = assertThrows<AssetStoreException> { store.checkWritable(AssetPrefixes.STUDENT_ICON) }

        assertTrue("SdkClientException" in error.message!!, error.message)
    }

    @Test
    fun `a region the SDK refuses is a store error when the store opens`() {
        val error =
            assertThrows<AssetStoreException> {
                AssetStores.open(settings().copy(s3 = AssetsProperties.S3(region = " ", endpoint = fake.endpoint)))
            }

        assertTrue("S3 bucket ${fake.bucket}" in error.message!!, error.message)
    }

    @Test
    fun `the writable check writes a probe under the prefix and removes it`() {
        store.checkWritable(AssetPrefixes.STUDENT_ICON)

        val probe = fake.requests("PUT").single().key(fake.bucket)!!
        assertTrue(Regex("^students/icon/_probe-[0-9a-f]{16}$").matches(probe), probe)
        assertEquals(probe, fake.requests("DELETE").single().key(fake.bucket))
        assertTrue(fake.objects.isEmpty())
        // Pruning a student's old icons never takes a probe for one.
        assertFalse(AssetKeys.isStudentIconFile(91001, probe))
        assertTrue(AssetKeys.isValidKey(probe))
    }

    @Test
    fun `an S3 store is never stopped`() {
        seed("STOP", byteArrayOf(1))

        assertFalse(store.isStopped())
        assertTrue(fake.requests.isEmpty())
    }

    @Test
    fun `the s3 setting opens an S3 store without sending anything`() {
        val opened = AssetStores.open(settings())

        assertIs<S3AssetStore>(opened)
        assertEquals("S3 bucket ${fake.bucket}", opened.toString())
        opened.close()
        assertTrue(fake.requests.isEmpty())
    }

    @Test
    fun `the production client, with no endpoint, opens too`() {
        // Without an endpoint the client would talk to AWS, where the fake cannot see what is
        // sent. So this case only opens, and with the fixed made-up keys rather than the default
        // chain: if opening ever sent something, it would fail and never sign with real keys.
        val opened = open(settings(endpoint = null))

        assertEquals("S3 bucket ${fake.bucket}", opened.toString())
    }

    companion object {
        private val CREDENTIALS =
            StaticCredentialsProvider.create(AwsBasicCredentials.create("FAKEACCESSKEY", "fake-secret-key"))
    }
}
