package mollu.openapifixture

import com.fasterxml.jackson.annotation.JsonTypeInfo
import com.fasterxml.jackson.annotation.JsonTypeName
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.models.Components
import io.swagger.v3.oas.models.OpenAPI
import mollu.archive.openapi.SealedOpenApiCustomizer
import org.junit.jupiter.api.Test
import org.springdoc.core.customizers.OpenApiCustomizer
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.SpringBootConfiguration
import org.springframework.boot.autoconfigure.EnableAutoConfiguration
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.web.SecurityFilterChain
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import io.swagger.v3.oas.models.media.Schema as SchemaModel

// The app has no sealed type yet (the tactic document arrives in spec 10, step 6), so this test
// brings its own. It lives outside `mollu.archive`: the app's component scan must not find the
// controller below, or it would end up in openapi/openapi.json.
//
// What it pins: SealedOpenApiCustomizer depends on the shape springdoc 3.2.1 produces. If a
// springdoc upgrade changes that shape, this fails here and not in step 6.

@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "type")
sealed interface Shape {
    // A property declared on the interface: springdoc puts it in the parent schema only.
    val label: String

    @JsonTypeName("circle")
    @Schema(name = "CircleShape")
    data class Circle(
        override val label: String,
        val radius: Int,
    ) : Shape

    @JsonTypeName("square")
    @Schema(name = "SquareShape")
    data class Square(
        override val label: String,
        val side: Int,
    ) : Shape
}

data class Drawing(
    val main: Shape,
    val shapes: List<Shape>,
)

@RestController
class DrawingController {
    @GetMapping("/api/fixture/drawing")
    fun drawing(): Drawing = Drawing(Shape.Circle("a", 1), listOf(Shape.Square("b", 2)))
}

@SpringBootConfiguration
@EnableAutoConfiguration
@Import(DrawingController::class)
class FixtureApplication {
    @Bean
    fun sealedOpenApiCustomizer(): OpenApiCustomizer = SealedOpenApiCustomizer(listOf(Shape::class))

    // The app's security settings are not scanned here. Without a chain of its own this context
    // would get Boot's default one, which wants a login for /v3/api-docs.
    @Bean
    fun openToAll(http: HttpSecurity): SecurityFilterChain =
        http.authorizeHttpRequests { it.anyRequest().permitAll() }.build()
}

@SpringBootTest(classes = [FixtureApplication::class])
@AutoConfigureMockMvc
class SealedOpenApiCustomizerTest {
    @Autowired
    lateinit var mockMvc: MockMvc

    private fun schemas(): JsonNode {
        val body =
            mockMvc
                .get("/v3/api-docs")
                .andReturn()
                .response
                .getContentAsString(Charsets.UTF_8)
        return JsonMapper
            .builder()
            .build()
            .readTree(body)
            .path("components")
            .path("schemas")
    }

    @Test
    fun `a sealed root becomes oneOf with a discriminator mapping`() {
        val shape = schemas().path("Shape")

        assertEquals(
            listOf("#/components/schemas/CircleShape", "#/components/schemas/SquareShape"),
            shape.path("oneOf").values().map { it.path("\$ref").asString() },
        )
        assertEquals("type", shape.path("discriminator").path("propertyName").asString())
        assertEquals(
            "#/components/schemas/CircleShape",
            shape
                .path("discriminator")
                .path("mapping")
                .path("circle")
                .asString(),
        )
    }

    @Test
    fun `a subtype is a plain object that carries its discriminator value`() {
        val circle = schemas().path("CircleShape")

        assertEquals(true, circle.path("allOf").isMissingNode)
        assertEquals(
            "circle",
            circle
                .path("properties")
                .path("type")
                .path("const")
                .asString(),
        )
        assertEquals(
            setOf("label", "radius", "type"),
            circle
                .path("required")
                .values()
                .map { it.asString() }
                .toSet(),
        )
    }

    @Test
    fun `a subtype carries the properties declared on the sealed interface`() {
        val schemas = schemas()

        for (name in listOf("CircleShape", "SquareShape")) {
            val subtype = schemas.path(name)
            assertEquals(
                "string",
                subtype
                    .path("properties")
                    .path("label")
                    .path("type")
                    .asString(),
                name,
            )
            assertTrue(subtype.path("required").values().any { it.asString() == "label" }, name)
            val properties = subtype.path("properties").propertyNames().toSet()
            val required = subtype.path("required").values().map { it.asString() }
            assertTrue(properties.containsAll(required), "$name: required $required, properties $properties")
        }
    }

    @Test
    fun `a required name with no property fails the customizer`() {
        val shapeRef = SchemaModel<Any>().`$ref`("#/components/schemas/Shape")

        fun subtype(
            property: String,
            required: List<String>,
        ): SchemaModel<*> =
            SchemaModel<Any>().apply {
                allOf =
                    listOf(
                        shapeRef,
                        SchemaModel<Any>().apply {
                            addProperty(
                                property,
                                SchemaModel<Any>().apply { addType("integer") },
                            )
                        },
                    )
                this.required = required
            }
        val openApi =
            OpenAPI().components(
                Components().apply {
                    addSchemas(
                        "Shape",
                        SchemaModel<Any>().apply {
                            addProperty(
                                "type",
                                SchemaModel<Any>().apply { addType("string") },
                            )
                        },
                    )
                    // `label` is required but nobody declares it, not the parent and not the subtype.
                    addSchemas("CircleShape", subtype("radius", listOf("label", "radius")))
                    addSchemas("SquareShape", subtype("side", listOf("side")))
                },
            )

        val error =
            assertFailsWith<IllegalStateException> { SealedOpenApiCustomizer(listOf(Shape::class)).customise(openApi) }
        assertTrue(error.message!!.contains("[label]"), error.message)
    }

    @Test
    fun `where the root is used there is a ref to it`() {
        val properties = schemas().path("Drawing").path("properties")

        assertEquals("#/components/schemas/Shape", properties.path("main").path("\$ref").asString())
        assertEquals(
            "#/components/schemas/Shape",
            properties
                .path("shapes")
                .path("items")
                .path("\$ref")
                .asString(),
        )
    }
}
