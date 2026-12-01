package mollu.archive.tactic

import org.junit.jupiter.api.Test
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider
import org.springframework.core.annotation.AnnotatedElementUtils
import org.springframework.core.type.classreading.MetadataReader
import org.springframework.core.type.filter.AnnotationTypeFilter
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.lang.reflect.Method
import java.lang.reflect.ParameterizedType
import java.lang.reflect.Type
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Every body of the tactic API goes through the strict mapper (plan step 6, section 9, test 12):
 * the request bodies and the answers of the request handlers implement [TacticJsonBody], which the
 * HTTP converter maps to [mollu.archive.tactic.document.TacticJson.mapper]. A new request type
 * without it would quietly be read by Boot's loose mapper.
 *
 * The error body does the opposite: [TacticProblem] is application/problem+json, for which the
 * strict mapper is not registered, so it must be left to Boot's mapper.
 */
class TacticJsonBodyTest {
    /** Without the scan's condition checks: the controller is for web applications only. */
    private fun controllers(): List<Class<*>> =
        object : ClassPathScanningCandidateComponentProvider(false) {
            override fun isCandidateComponent(metadataReader: MetadataReader): Boolean =
                AnnotationTypeFilter(RestController::class.java).match(metadataReader, metadataReaderFactory)
        }.findCandidateComponents("mollu.archive.tactic")
            .map { Class.forName(it.beanClassName) }

    /** `@RequestMapping` itself or as the meta-annotation of `@GetMapping` and the others. */
    private fun handlers(controller: Class<*>): List<Method> =
        controller.declaredMethods.filter { AnnotatedElementUtils.hasAnnotation(it, RequestMapping::class.java) }

    /** The type written as the body, or null when there is none. */
    private fun bodyType(type: Type): Class<*>? {
        val body =
            if (type is ParameterizedType &&
                type.rawType == ResponseEntity::class.java
            ) {
                type.actualTypeArguments[0]
            } else {
                type
            }
        val bodyClass = (if (body is ParameterizedType) body.rawType else body) as Class<*>
        return bodyClass.takeUnless {
            it == Void::class.java || it == Void.TYPE || it == Unit::class.java
        }
    }

    @Test
    fun `every request and answer body of the tactic controllers is a TacticJsonBody`() {
        val controllers = controllers()
        assertEquals(
            setOf(
                TacticController::class.java,
                MyTacticController::class.java,
                TacticListController::class.java,
                MyBookmarkController::class.java,
            ),
            controllers.toSet(),
        )

        val handlers = controllers.flatMap { handlers(it) }
        assertEquals(15, handlers.size, handlers.toString())
        for (handler in handlers) {
            assertFalse(handler.isAnnotationPresent(ExceptionHandler::class.java), handler.name)
            handler.parameters
                .filter { it.isAnnotationPresent(RequestBody::class.java) }
                .forEach {
                    assertTrue(
                        TacticJsonBody::class.java.isAssignableFrom(it.type),
                        "${handler.name}: ${it.type}",
                    )
                }
            bodyType(handler.genericReturnType)?.let {
                assertTrue(TacticJsonBody::class.java.isAssignableFrom(it), "${handler.name} returns $it")
            }
        }
        // The delete answers no body, and every other handler does.
        assertEquals(
            listOf("deleteTactic"),
            handlers.filter { bodyType(it.genericReturnType) == null }.map { it.name },
        )
    }

    @Test
    fun `the error body is not a TacticJsonBody`() {
        assertFalse(TacticJsonBody::class.java.isAssignableFrom(TacticProblem::class.java))
        val errorBodies =
            TacticController::class.java.declaredMethods
                .filter { it.isAnnotationPresent(ExceptionHandler::class.java) }
                .map { bodyType(it.genericReturnType) }
        assertEquals(listOf<Class<*>?>(TacticProblem::class.java, TacticProblem::class.java), errorBodies)
        assertEquals(
            listOf<Class<*>?>(TacticProblem::class.java),
            MyTacticController::class.java.declaredMethods
                .filter { it.isAnnotationPresent(ExceptionHandler::class.java) }
                .map { bodyType(it.genericReturnType) },
        )
    }
}
