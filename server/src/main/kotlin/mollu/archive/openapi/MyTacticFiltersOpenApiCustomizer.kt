package mollu.archive.openapi

import io.swagger.v3.oas.models.OpenAPI
import org.springdoc.core.customizers.OpenApiCustomizer

/**
 * Writes the public list's filters on `GET /me/tactics`, which takes them too (direction.md 41):
 * every parameter of `publicTactics` but its own `sort`, `page` and `liked`, before the ones
 * `myTactics` declares. One list of annotations (TacticListController) describes both.
 */
class MyTacticFiltersOpenApiCustomizer : OpenApiCustomizer {
    override fun customise(openApi: OpenAPI) {
        val operations =
            openApi.paths
                ?.values
                ?.flatMap { it.readOperations() }
                .orEmpty()
        val list = operations.single { it.operationId == "publicTactics" }
        val mine = operations.single { it.operationId == "myTactics" }
        val filters = list.parameters.filter { it.name !in LIST_ONLY }
        mine.parameters = filters + mine.parameters.orEmpty()
    }

    private companion object {
        val LIST_ONLY = setOf("sort", "page", "liked")
    }
}
