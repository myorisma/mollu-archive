package mollu.archive.openapi

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.tactic.GradeMatch
import mollu.archive.tactic.TacticSort
import org.junit.jupiter.api.Test
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The tactic types in the generated files (plan step 6, section 9, test 11). It reads the committed
 * `openapi/openapi.json`, which OpenApiFileTest holds to the code, and `web/src/generated/api.d.ts`,
 * which the web check holds to that file.
 */
class TacticOpenApiTest {
    private val openApiFile: Path = Path.of(System.getProperty("mollu.openApiFile"))
    private val schemas: JsonNode =
        JsonMapper
            .builder()
            .build()
            .readTree(Files.readString(openApiFile))
            .path("components")
            .path("schemas")

    private val roots = listOf("Step", "Timing", "Block", "Target")

    private fun subtypes(root: String): List<String> =
        schemas
            .path(root)
            .path("oneOf")
            .values()
            .map { it.path("\$ref").asString().removePrefix("#/components/schemas/") }

    private fun names(node: JsonNode): Set<String> = node.values().map { it.asString() }.toSet()

    @Test
    fun `every step and block carries its id, and every subtype requires only what it has`() {
        assertEquals(listOf("CardStep", "DividerStep"), subtypes("Step"))
        assertEquals(listOf("BasicBlock", "CopyBlock", "CustomBlock", "ExBlock", "GimmickBlock"), subtypes("Block"))
        assertEquals(
            listOf("AutoTiming", "CostTiming", "ImmediateTiming", "NoneTiming", "TimeRemainingTiming"),
            subtypes("Timing"),
        )
        assertEquals(listOf("BossTarget", "CustomTarget", "GimmickTarget", "StudentTarget"), subtypes("Target"))

        for (name in subtypes("Step") + subtypes("Block")) {
            val schema = schemas.path(name)
            assertEquals(
                "string",
                schema
                    .path("properties")
                    .path("id")
                    .path("type")
                    .asString(),
                name,
            )
            assertTrue("id" in names(schema.path("required")), name)
        }
        for (name in roots.flatMap { subtypes(it) }) {
            val schema = schemas.path(name)
            val properties = schema.path("properties").propertyNames().toSet()
            val required = names(schema.path("required"))
            assertTrue(properties.containsAll(required), "$name: required $required, properties $properties")
        }
    }

    @Test
    fun `the slot is one of its lowercase codes`() {
        assertEquals(
            listOf("striker1", "striker2", "striker3", "striker4", "special1", "special2"),
            schemas
                .path("Member")
                .path("properties")
                .path("slot")
                .path("enum")
                .values()
                .map { it.asString() },
        )
    }

    @Test
    fun `the public list's parameters are written out with the codes the server takes`() {
        val parameters =
            JsonMapper
                .builder()
                .build()
                .readTree(Files.readString(openApiFile))
                .path("paths")
                .path("/api/v1/tactics")
                .path("get")
                .path("parameters")
                .values()
                .associateBy { it.path("name").asString() }
        assertEquals(
            setOf(
                "boss",
                "content",
                "terrain",
                "armorType",
                "difficulty",
                "include",
                "exclude",
                "assist",
                "gradeMatch",
                "minParties",
                "maxParties",
                "sort",
                "page",
                "liked",
            ),
            parameters.keys,
        )

        // The annotations write the codes a second time; this holds them to the enums. A repeated
        // parameter (armorType, spec 8) has them on its items.
        fun codes(name: String): List<String> {
            val schema = parameters.getValue(name).path("schema")
            val values = if (schema.path("type").asString() == "array") schema.path("items") else schema
            return values.path("enum").values().map { it.asString() }
        }
        assertEquals(
            "array",
            parameters
                .getValue("armorType")
                .path("schema")
                .path("type")
                .asString(),
        )
        assertEquals(Content.entries.map { it.code }, codes("content"))
        assertEquals(Terrain.entries.map { it.code }, codes("terrain"))
        assertEquals(ArmorType.entries.map { it.code }, codes("armorType"))
        assertEquals(Difficulty.entries.map { it.code }, codes("difficulty"))
        assertEquals(GradeMatch.entries.map { it.code }, codes("gradeMatch"))
        assertEquals(TacticSort.entries.map { it.code }, codes("sort"))
    }

    @Test
    fun `my tactics take the public list's filters, described the same, with their own sort and visibility`() {
        val paths =
            JsonMapper
                .builder()
                .build()
                .readTree(Files.readString(openApiFile))
                .path("paths")

        fun parameters(path: String): List<JsonNode> =
            paths
                .path(path)
                .path("get")
                .path("parameters")
                .values()
                .toList()
        val own = setOf("sort", "page", "liked")
        val filters = parameters("/api/v1/tactics").filter { it.path("name").asString() !in own }
        val mine = parameters("/api/v1/me/tactics").associateBy { it.path("name").asString() }

        assertEquals(
            filters.map { it.path("name").asString() }.toSet() + setOf("visibility", "sort", "page"),
            mine.keys,
        )
        for (filter in filters) assertEquals(filter, mine.getValue(filter.path("name").asString()))
    }

    @Test
    fun `the fork and the likes are described with their answers, and the bookmarks are gone`() {
        val paths =
            JsonMapper
                .builder()
                .build()
                .readTree(Files.readString(openApiFile))
                .path("paths")

        fun answer(
            path: String,
            method: String,
            status: String,
        ): String =
            paths
                .path(path)
                .path(method)
                .path("responses")
                .path(status)
                .path("content")
                .path("application/json")
                .path("schema")
                .path("\$ref")
                .asString()
                .removePrefix("#/components/schemas/")

        assertEquals("ForkTacticResponse", answer("/api/v1/tactics/{publicId}/fork", "post", "201"))
        for (method in listOf("put", "delete")) {
            assertEquals("LikeResponse", answer("/api/v1/tactics/{publicId}/like", method, "200"))
        }
        // Bookmarks were merged into likes on 2026-12-05 (spec 14 item 74): their paths are gone,
        // and the list's filter is `liked`.
        assertTrue(paths.path("/api/v1/me/bookmarks").isMissingNode)
        assertTrue(paths.path("/api/v1/tactics/{publicId}/bookmark").isMissingNode)
        assertTrue(schemas.path("BookmarkResponse").isMissingNode)
        assertTrue(
            "liked" in
                paths
                    .path("/api/v1/tactics")
                    .path("get")
                    .path("parameters")
                    .values()
                    .map { it.path("name").asString() },
        )
        assertEquals(setOf("liked", "likeCount"), names(schemas.path("LikeResponse").path("required")))

        // The read: the reactions are always there; the original only for a fork, and its ID and
        // title only when available.
        val read = names(schemas.path("TacticResponse").path("required"))
        assertTrue(read.containsAll(setOf("likeCount", "liked")), read.toString())
        assertTrue(
            schemas
                .path("TacticResponse")
                .path("properties")
                .path("bookmarked")
                .isMissingNode,
        )
        assertFalse("forkedFrom" in read)
        assertEquals(setOf("available"), names(schemas.path("TacticForkedFrom").path("required")))
        // The liked filter's items may have no publish time.
        assertFalse("publishedAt" in names(schemas.path("TacticListItem").path("required")))

        val types = Files.readString(apiTypesFile()).replace("\r\n", "\n")
        assertTrue(types.contains("""forkedFrom?: components["schemas"]["TacticForkedFrom"] | null;"""))
    }

    @Test
    fun `the marker interface is no schema`() {
        assertFalse(schemas.has("TacticJsonBody"))
    }

    @Test
    fun `a draft is a JSON object with any members, and the edit answer's may be null`() {
        assertEquals(
            JsonMapper.builder().build().readTree("""{"type":"object","additionalProperties":true}"""),
            schemas.path("JsonNode"),
        )
        assertEquals(
            "#/components/schemas/JsonNode",
            schemas
                .path("SaveDraftRequest")
                .path("properties")
                .path("draft")
                .path("\$ref")
                .asString(),
        )
        assertTrue("draft" in names(schemas.path("SaveDraftRequest").path("required")))
        assertEquals(
            listOf("#/components/schemas/JsonNode", "null"),
            schemas
                .path("TacticEditResponse")
                .path("properties")
                .path("draft")
                .path("oneOf")
                .values()
                .map { if (it.has("\$ref")) it.path("\$ref").asString() else it.path("type").asString() },
        )

        // What the screen gets from it.
        val types = Files.readString(apiTypesFile()).replace("\r\n", "\n")
        assertTrue(Regex("""\n {8}JsonNode: \{\n {12}\[key: string]: unknown;\n {8}};""").containsMatchIn(types))
        assertTrue(
            Regex(
                """\n {8}SaveDraftRequest: \{\n {12}draft: components\["schemas"]\["JsonNode"];""",
            ).containsMatchIn(types),
        )
        assertTrue(types.contains("""draft?: components["schemas"]["JsonNode"] | null;"""))
        assertFalse(types.contains("TacticJsonBody"))
    }

    @Test
    fun `the error body describes its errors`() {
        val problem = schemas.path("TacticProblem").path("properties")
        for (name in listOf("title", "status", "detail", "code", "errors", "currentRevision")) {
            assertTrue(problem.has(name), name)
        }
        assertFalse(problem.has("type"))
        assertFalse(problem.has("instance"))
        assertEquals(
            "#/components/schemas/TacticError",
            problem
                .path("errors")
                .path("items")
                .path("\$ref")
                .asString(),
        )
        assertEquals(setOf("path", "reason"), names(schemas.path("TacticError").path("required")))
    }

    /** `web/src/generated/api.d.ts`, from the repository root above `server/openapi/`. */
    private fun apiTypesFile(): Path =
        openApiFile
            .toAbsolutePath()
            .parent.parent.parent
            .resolve("web/src/generated/api.d.ts")
}
