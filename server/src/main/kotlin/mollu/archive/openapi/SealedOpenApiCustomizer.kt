package mollu.archive.openapi

import com.fasterxml.jackson.annotation.JsonTypeInfo
import com.fasterxml.jackson.annotation.JsonTypeName
import io.swagger.v3.oas.models.OpenAPI
import io.swagger.v3.oas.models.media.Discriminator
import io.swagger.v3.oas.models.media.Schema
import org.springdoc.core.customizers.OpenApiCustomizer
import kotlin.reflect.KClass
import io.swagger.v3.oas.annotations.media.Schema as SchemaAnnotation

private const val REF_PREFIX = "#/components/schemas/"

/**
 * Rewrites what springdoc 3.2.1 produces for a Kotlin sealed interface into the plain
 * "oneOf + discriminator" form, so that a TypeScript generator can build a union that narrows.
 *
 * springdoc alone gives:
 * - parent  `Block`:   `{ discriminator: { propertyName: "type" }, properties: { type: string } }` (no mapping, no oneOf)
 * - subtype `ExBlock`: `{ allOf: [ { $ref: Block }, { properties... } ] }` (the value "ex" appears nowhere)
 * - where it is used:  an inline `oneOf` of the subtypes
 *
 * After this customizer:
 * - parent:  `{ oneOf: [ $ref subtypes ], discriminator: { propertyName, mapping: { ex: ExBlock, ... } } }`
 * - subtype: `{ type: object, properties: { type: { const: "ex" }, ... }, required: [ "type", ... ] }`,
 *   which also carries the parent's own properties and required names (an `id` declared on the
 *   sealed interface lives only in the parent schema otherwise)
 * - where it is used: `$ref` to the parent
 *
 * The discriminator property and the values are read from the Jackson annotations
 * (@JsonTypeInfo, @JsonTypeName), and the subtypes from Kotlin (`sealedSubclasses`),
 * so they are not written a second time.
 */
class SealedOpenApiCustomizer(
    private val roots: List<KClass<*>>,
) : OpenApiCustomizer {
    override fun customise(openApi: OpenAPI) {
        val schemas = openApi.components?.schemas ?: return
        val subtypeRefsByRoot = mutableMapOf<String, Set<String>>()

        for (root in roots) {
            val rootName = schemaName(root)
            // A root that no endpoint uses is not in the document.
            if (rootName !in schemas) continue
            val property =
                root.java.getAnnotation(JsonTypeInfo::class.java)?.property
                    ?: error("${root.simpleName} has no @JsonTypeInfo")
            check(root.isSealed) { "${root.simpleName} is not sealed" }

            val parent = schemas.getValue(rootName)
            val mapping = linkedMapOf<String, String>()
            for (subtype in root.sealedSubclasses.sortedBy { schemaName(it) }) {
                val subtypeName = schemaName(subtype)
                val value =
                    subtype.java.getAnnotation(JsonTypeName::class.java)?.value
                        ?: error("${subtype.qualifiedName} has no @JsonTypeName")
                val schema =
                    schemas[subtypeName]
                        ?: error(
                            "No schema named $subtypeName. Is @Schema(name = ...) missing on ${subtype.qualifiedName}?",
                        )
                schemas[subtypeName] = flatten(schema, parent, rootName, property, value)
                check(mapping.put(value, REF_PREFIX + subtypeName) == null) { "$value is used twice in $rootName" }
            }

            schemas[rootName] =
                Schema<Any>().apply {
                    oneOf = mapping.values.map { Schema<Any>().`$ref`(it) }
                    discriminator = Discriminator().propertyName(property).mapping(mapping)
                }
            subtypeRefsByRoot[REF_PREFIX + rootName] = mapping.values.toSet()
        }

        schemas.values.forEach { pointAtRoots(it, subtypeRefsByRoot) }
    }

    private fun schemaName(type: KClass<*>): String =
        type.java
            .getAnnotation(SchemaAnnotation::class.java)
            ?.name
            ?.takeIf { it.isNotEmpty() }
            ?: type.simpleName!!

    /**
     * `allOf: [ $ref parent, { own properties } ]` becomes one object that carries the discriminator
     * value and the parent's properties. The parent schema is replaced by the oneOf afterwards, so
     * what it declared (an `id` on the interface) is copied here first.
     */
    private fun flatten(
        schema: Schema<*>,
        parent: Schema<*>,
        rootName: String,
        property: String,
        value: String,
    ): Schema<*> {
        val parts = schema.allOf ?: error("Expected allOf in a subtype of $rootName")
        check(parts.any { it.`$ref` == REF_PREFIX + rootName }) { "Subtype does not refer to $rootName" }
        val own = parts.filter { it.`$ref` == null }
        check(own.size <= 1) { "Expected at most one inline part in a subtype of $rootName" }

        val properties = linkedMapOf<String, Schema<*>>()
        properties[property] =
            Schema<Any>().apply {
                addType("string")
                setConst(value)
            }
        parent.properties?.forEach { (name, propertySchema) ->
            if (name != property) properties[name] = propertySchema
        }
        own.firstOrNull()?.properties?.forEach { (name, propertySchema) -> properties[name] = propertySchema }

        val required =
            (
                listOf(property) +
                    parent.required.orEmpty() +
                    own.firstOrNull()?.required.orEmpty() +
                    schema.required.orEmpty()
            ).distinct()
        val missing = required.filter { it !in properties }
        check(missing.isEmpty()) { "A subtype of $rootName requires $missing but has no such properties" }

        return Schema<Any>().apply {
            addType("object")
            setProperties(properties)
            this.required = required
        }
    }

    /** An inline `oneOf` that lists exactly the subtypes of a root becomes a `$ref` to the root. */
    private fun pointAtRoots(
        schema: Schema<*>,
        subtypeRefsByRoot: Map<String, Set<String>>,
    ) {
        schema.properties?.forEach { (name, property) ->
            schema.properties[name] = replaced(property, subtypeRefsByRoot)
        }
        schema.items?.let { schema.items = replaced(it, subtypeRefsByRoot) }
    }

    private fun replaced(
        schema: Schema<*>,
        subtypeRefsByRoot: Map<String, Set<String>>,
    ): Schema<*> {
        pointAtRoots(schema, subtypeRefsByRoot)
        val options = schema.oneOf ?: return schema
        val refs = options.mapNotNull { it.`$ref` }.toSet()
        val others = options.filter { it.`$ref` == null }
        val root = subtypeRefsByRoot.entries.firstOrNull { it.value == refs }?.key ?: return schema
        val rootRef = Schema<Any>().`$ref`(root)
        if (others.isEmpty()) return rootRef
        // Nullable: keep `oneOf: [ $ref root, { type: null } ]`.
        schema.oneOf = listOf<Schema<*>>(rootRef) + others
        return schema
    }
}
