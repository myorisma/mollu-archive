package mollu.archive.basedata.images

import mollu.archive.assets.AssetKeys
import mollu.archive.assets.AssetPrefixes
import mollu.archive.assets.LocalFolderAssetStore
import mollu.archive.assets.TestPng
import mollu.archive.assets.UiIconKind
import mollu.archive.basedata.BaseDataDbTest
import mollu.archive.jooq.tables.records.UiIconsRecord
import mollu.archive.jooq.tables.references.UI_ICONS
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import java.nio.file.Path
import kotlin.io.path.createDirectories
import kotlin.io.path.writeBytes
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The terrain and type icon copy (step 11d) against the test database, a local folder store and a
 * stand-in for SchaleDB on 127.0.0.1 that answers made-up PNG files. No internet, no game image.
 */
class UiIconCopyTest : BaseDataDbTest() {
    @Autowired
    lateinit var copier: UiIconCopier

    @TempDir
    lateinit var root: Path

    lateinit var store: LocalFolderAssetStore

    @BeforeEach
    fun pointAtTheStandIn() {
        server.reset()
        store = LocalFolderAssetStore(root)
        dsl.execute("update ui_icons set storage_key = null, copied_from = null, taken_down = false, source_url = null")
        for ((index, icon) in ICONS.withIndex()) {
            dsl
                .update(UI_ICONS)
                .set(UI_ICONS.SOURCE_URL, server.baseUrl + icon.path)
                .where(UI_ICONS.KIND.eq(icon.kind.value), UI_ICONS.CODE.eq(icon.code))
                .execute()
            server.answer(icon.path, 200, "image/png", TestPng.bytes(index))
        }
    }

    private fun row(icon: Icon): UiIconsRecord =
        dsl.selectFrom(UI_ICONS).where(UI_ICONS.KIND.eq(icon.kind.value), UI_ICONS.CODE.eq(icon.code)).fetchSingle()

    private fun expectedKey(index: Int) =
        ICONS[index].let { AssetKeys.uiIcon(it.kind.prefix, it.code, TestPng.bytes(index)) }

    private fun flag(scope: String) {
        dsl.execute(
            "insert into operation_flags (flag, scope, note, set_at) values ('assets_taken_down', ?, 'test', now())",
            scope,
        )
    }

    @Test
    fun `the five icons are copied once, and a second run sends no request`() {
        val first = copier.run(store = store)

        assertEquals(0, first.exitCode, first.toString())
        assertEquals(listOf(5, 0, 5), listOf(first.copied, first.unchanged, first.requests))
        for ((index, icon) in ICONS.withIndex()) {
            val row = row(icon)
            assertEquals(expectedKey(index), row.storageKey)
            assertEquals(server.baseUrl + icon.path, row.copiedFrom)
            assertContentEquals(TestPng.bytes(index), store.read(row.storageKey!!))
        }
        assertTrue(server.accepts.all { it == "image/png" }, server.accepts.toString())
        // The class rows are not this copy's.
        assertNull(dsl.fetchValue("select storage_key from ui_icons where code = 'striker'"))

        server.requests.clear()
        val second = copier.run(store = store)
        assertEquals(listOf(0, 5, 0), listOf(second.copied, second.unchanged, second.requests))
        assertEquals(emptyList(), server.requests)
    }

    @Test
    fun `a new picture gets a new key and the old object goes`() {
        copier.run(store = store)
        val old = expectedKey(0)
        server.answer(ICONS[0].path, 200, "image/png", TestPng.bytes(99))

        val result = copier.run(all = true, store = store)

        assertEquals(0, result.exitCode, result.toString())
        val now = AssetKeys.uiIcon(AssetPrefixes.UI_TERRAIN, "indoor", TestPng.bytes(99))
        assertEquals(now, row(ICONS[0]).storageKey)
        assertEquals(1, result.pruned)
        assertNull(store.read(old))
    }

    @Test
    fun `a web page instead of a PNG is notPng and the row stays empty`() {
        server.answerPage(ICONS[3].path)
        server.answer(ICONS[4].path, 200, "image/png", "not a png".toByteArray())

        val result = copier.run(store = store)

        assertEquals(2, result.exitCode)
        assertEquals(
            listOf("attack" to StudentIconFailureReason.NOT_PNG, "defense" to StudentIconFailureReason.BAD_SIGNATURE),
            result.failures.map { it.code to it.reason },
        )
        assertNull(row(ICONS[3]).storageKey)
        assertEquals(3, result.copied)
    }

    @Test
    fun `the first block signal stops the run`() {
        server.answer(ICONS[0].path, 429, "text/plain", "slow down".toByteArray())

        val result = copier.run(store = store)

        assertEquals(1, result.exitCode)
        assertTrue("block signal" in result.error!!, result.error)
        assertEquals(1, server.requests.size)
    }

    @Test
    fun `taken down icons are skipped without a request`() {
        flag(AssetPrefixes.UI_TERRAIN)
        dsl.execute("update ui_icons set taken_down = true where kind = 'type' and code = 'defense'")

        val result = copier.run(store = store)

        assertEquals(0, result.exitCode, result.toString())
        assertEquals(listOf(1, 4), listOf(result.copied, result.takenDown))
        assertEquals(listOf(ICONS[3].path), server.requests.toList())
        assertEquals(emptyList(), store.list(AssetPrefixes.UI_TERRAIN))
    }

    @Test
    fun `an address off the base URL is refused without a request, and no address is noSource`() {
        dsl.execute("update ui_icons set source_url = 'https://example.com/x.png' where code = 'street'")
        dsl.execute("update ui_icons set source_url = null where code = 'outdoor'")

        val result = copier.run(store = store)

        assertEquals(2, result.exitCode)
        assertEquals(listOf(StudentIconFailureReason.SOURCE_NOT_ALLOWED), result.failures.map { it.reason })
        assertEquals(1, result.noSource)
        assertEquals(3, server.requests.size)
    }

    @Test
    fun `saved files are read without the internet`(
        @TempDir saved: Path,
    ) {
        for ((index, icon) in ICONS.withIndex()) {
            val key = expectedKey(index)
            saved.resolve(icon.kind.prefix).createDirectories().resolve(key.substringAfterLast('/')).writeBytes(
                TestPng.bytes(index),
            )
        }

        val result = copier.run(store = store, source = UiIconFileSource(saved, UiIconKind.MAX_BYTES))

        assertEquals(listOf(0, 5, 0), listOf(result.exitCode, result.copied, result.requests))
        assertEquals(emptyList(), server.requests)
    }

    data class Icon(
        val kind: UiIconKind,
        val code: String,
        val path: String,
    )

    companion object {
        val ICONS =
            listOf(
                Icon(UiIconKind.TERRAIN, "indoor", "/images/ui/Terrain_Indoor.png"),
                Icon(UiIconKind.TERRAIN, "outdoor", "/images/ui/Terrain_Outdoor.png"),
                Icon(UiIconKind.TERRAIN, "street", "/images/ui/Terrain_Street.png"),
                Icon(UiIconKind.TYPE, "attack", "/images/ui/Type_Attack.png"),
                Icon(UiIconKind.TYPE, "defense", "/images/ui/Type_Defense.png"),
            )

        private val server = IconServer()

        @JvmStatic
        @DynamicPropertySource
        fun settings(registry: DynamicPropertyRegistry) {
            registry.add("mollu.import.schaledb.base-url") { server.baseUrl }
            registry.add("mollu.ui-icons.http.delay") { "0" }
            registry.add("mollu.ui-icons.http.connect-timeout") { "2s" }
            registry.add("mollu.ui-icons.http.read-timeout") { "2s" }
        }

        @JvmStatic
        @AfterAll
        fun stopServer() = server.close()
    }
}
