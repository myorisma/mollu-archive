package mollu.archive.openapi

import io.swagger.v3.oas.models.OpenAPI
import io.swagger.v3.oas.models.media.Schema
import org.springdoc.core.customizers.OpenApiCustomizer

/**
 * Describes Jackson's `JsonNode` as a JSON object with any members (plan step 6, section 4 "초안").
 * The API's only JSON trees are the tactic drafts, which the screen shapes and the server keeps as
 * objects (it refuses anything else).
 *
 * springdoc 3.2.1 in OpenAPI 3.1 mode writes `JsonNode` as the empty schema `{}`, and a field's
 * `@Schema(additionalProperties = TRUE)` lands next to the `$ref` (ignored there) or, on a
 * nullable field, nowhere. openapi-typescript 7.13.0 turns `{}` into `unknown`. After this
 * customizer the shared schema is `{ type: object, additionalProperties: true }`, which becomes
 * `{ [key: string]: unknown }`, and every field that points at it says so.
 */
class JsonObjectOpenApiCustomizer(
    private val schemaName: String = "JsonNode",
) : OpenApiCustomizer {
    override fun customise(openApi: OpenAPI) {
        val schemas = openApi.components?.schemas ?: return
        val schema = schemas[schemaName] ?: return
        check(schema.properties.isNullOrEmpty() && schema.`$ref` == null && schema.types.isNullOrEmpty()) {
            "$schemaName is no longer springdoc's empty schema: $schema"
        }
        schemas[schemaName] =
            Schema<Any>().apply {
                addType("object")
                additionalProperties = true
            }
    }
}
