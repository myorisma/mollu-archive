package mollu.archive.openapi

import io.swagger.v3.oas.models.OpenAPI
import io.swagger.v3.oas.models.media.Schema
import org.springdoc.core.customizers.OpenApiCustomizer
import java.util.Collections
import java.util.IdentityHashMap

/**
 * Adds `null` to the `enum` of every schema whose `type` allows null.
 *
 * springdoc 3.2.1 writes a nullable Kotlin enum property as `{ type: [string, null], enum: [codes] }`.
 * Under JSON Schema 2020-12 (OpenAPI 3.1) `enum` alone limits the values, so that schema rejects
 * the `null` the server sends. After this customizer the enum is `[codes..., null]`.
 */
class NullableEnumOpenApiCustomizer : OpenApiCustomizer {
    override fun customise(openApi: OpenAPI) {
        // By identity: two equal schema objects must both be visited.
        val seen = Collections.newSetFromMap(IdentityHashMap<Schema<*>, Boolean>())
        openApi.components
            ?.schemas
            ?.values
            ?.forEach { visit(it, seen) }
        openApi.paths?.values?.flatMap { it.readOperations() }?.forEach { operation ->
            operation.parameters?.forEach { visit(it.schema, seen) }
            operation.requestBody
                ?.content
                ?.values
                ?.forEach { visit(it.schema, seen) }
            operation.responses?.values?.forEach { response ->
                response.content?.values?.forEach { visit(it.schema, seen) }
            }
        }
    }

    private fun visit(
        schema: Schema<*>?,
        seen: MutableSet<Schema<*>>,
    ) {
        if (schema == null || !seen.add(schema)) return

        val values = schema.enum
        if (values != null && schema.types.orEmpty().contains("null") && null !in values) {
            @Suppress("UNCHECKED_CAST")
            (schema as Schema<Any?>).addEnumItemObject(null)
        }
        schema.properties?.values?.forEach { visit(it, seen) }
        visit(schema.items, seen)
        (schema.additionalProperties as? Schema<*>)?.let { visit(it, seen) }
        listOfNotNull(schema.allOf, schema.anyOf, schema.oneOf).flatten().forEach { visit(it, seen) }
    }
}
