package mollu.archive.tactic

import jakarta.servlet.http.Cookie
import mollu.archive.account.Role
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.security.Viewer
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertAll
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.web.servlet.get
import kotlin.test.assertEquals

/**
 * The read rule of spec 3.3 and 11.4 in all 24 cells (plan step 6, section 9, test 7): visibility
 * three × hidden or not × four viewers. Each cell holds three things to the table below: the API's
 * `GET` (200 or the 404 of a tactic that does not exist), the jOOQ condition
 * ([TacticRules.readableBy] in a `count(*)`), and the Kotlin rule ([TacticRules.canRead] on the row
 * read through JPA). The `GET` and the count are both the jOOQ condition, so the Kotlin rule, which
 * decides the writes' 403 or 404, is held only by the third.
 *
 * The viewers log in with a member session as the login leaves it, the admin with the admin role.
 */
class TacticReadRuleTest : TacticDbTest() {
    @Autowired
    lateinit var tactics: TacticRepository

    private enum class Who { VISITOR, AUTHOR, OTHER_MEMBER, ADMIN }

    /** Visibility and hidden → who reads. The answer key, written out cell by cell. */
    private val readers: Map<Pair<Visibility, Boolean>, Set<Who>> =
        mapOf(
            (Visibility.PRIVATE to false) to setOf(Who.AUTHOR),
            (Visibility.PRIVATE to true) to setOf(Who.AUTHOR),
            (Visibility.LINK to false) to setOf(Who.VISITOR, Who.AUTHOR, Who.OTHER_MEMBER, Who.ADMIN),
            (Visibility.LINK to true) to setOf(Who.AUTHOR, Who.ADMIN),
            (Visibility.PUBLIC to false) to setOf(Who.VISITOR, Who.AUTHOR, Who.OTHER_MEMBER, Who.ADMIN),
            (Visibility.PUBLIC to true) to setOf(Who.AUTHOR, Who.ADMIN),
        )

    private data class Reader(
        val viewer: Viewer?,
        val session: Cookie?,
    )

    @Test
    fun `the API, the jOOQ condition and the Kotlin rule read the 24 cells as spec 3_3 says`() {
        val author = insertMember("read-rule-author")
        val other = insertMember("read-rule-other")
        val admin = insertMember("read-rule-admin", role = "admin")
        val readersBy =
            mapOf(
                Who.VISITOR to Reader(null, null),
                Who.AUTHOR to Reader(Viewer(author, isAdmin = false), memberSessionCookie(author, Role.MEMBER)),
                Who.OTHER_MEMBER to Reader(Viewer(other, isAdmin = false), memberSessionCookie(other, Role.MEMBER)),
                Who.ADMIN to Reader(Viewer(admin, isAdmin = true), memberSessionCookie(admin, Role.ADMIN)),
            )
        val publicIds =
            readers.keys.associateWith { (visibility, hidden) ->
                val publicId = tactics.saveAndFlush(newTactic(author)).publicId
                if (visibility != Visibility.PRIVATE) setVisibility(publicId, visibility)
                if (hidden) hide(publicId)
                publicId
            }
        assertEquals(24, readers.size * readersBy.size)

        assertAll(
            readers.flatMap { (cell, expected) ->
                val publicId = publicIds.getValue(cell)
                val access = tactics.findByPublicId(publicId)!!.access()
                assertEquals(cell, access.visibility to (access.hiddenAt != null), "Row of $cell")
                readersBy.map { (who, reader) ->
                    {
                        val label = "${cell.first}, hidden ${cell.second}, $who"
                        val readable = who in expected
                        val status =
                            mockMvc
                                .get("/api/v1/tactics/$publicId") { reader.session?.let { cookie(it) } }
                                .andReturn()
                                .response.status
                        assertEquals(if (readable) 200 else 404, status, "GET: $label")
                        val counted =
                            dsl.fetchCount(
                                TACTICS,
                                TACTICS.PUBLIC_ID.eq(publicId).and(TacticRules.readableBy(reader.viewer)),
                            )
                        assertEquals(if (readable) 1 else 0, counted, "readableBy: $label")
                        assertEquals(readable, TacticRules.canRead(access, reader.viewer), "canRead: $label")
                    }
                }
            },
        )
    }
}
