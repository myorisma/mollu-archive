package mollu.archive.tactic

import org.jooq.DSLContext
import kotlin.test.assertEquals

/**
 * The party summary oracle (plan step 6, section 9, test 8): the summary the server wrote, held to
 * the one PostgreSQL derives from the stored jsonb document by itself. Two different roads to the
 * same rows, so a summary left over from an earlier save, a party numbered again or a key sorted
 * as text shows as a difference.
 */
object TacticSummaryOracle {
    data class PartyRow(
        val partyNo: Int,
        val compositionKey: String,
    )

    data class MemberRow(
        val partyNo: Int,
        val slot: String,
        val studentId: Int,
        val assist: Boolean,
        val grade: Int?,
    )

    /** The stored summary of [tacticId]. */
    fun stored(
        dsl: DSLContext,
        tacticId: Long,
    ): Pair<List<PartyRow>, List<MemberRow>> =
        partyRows(
            dsl,
            "select party_no, composition_key from tactic_parties where tactic_id = ? order by party_no",
            tacticId,
        ) to
            memberRows(
                dsl,
                "select party_no, slot, student_id, assist, grade from tactic_party_members where tactic_id = ? " +
                    "order by party_no, slot",
                tacticId,
            )

    /** The summary computed from the stored document in SQL. */
    fun fromDocument(
        dsl: DSLContext,
        tacticId: Long,
    ): Pair<List<PartyRow>, List<MemberRow>> =
        partyRows(
            dsl,
            """
            select p.ordinality::int as party_no,
                   string_agg(m.value->>'studentId', '-' order by (m.value->>'studentId')::int) as composition_key
            from tactics t
            cross join lateral jsonb_array_elements(t.document->'parties') with ordinality as p(value, ordinality)
            cross join lateral jsonb_array_elements(p.value->'members') as m(value)
            where t.id = ?
            group by p.ordinality
            order by party_no
            """.trimIndent(),
            tacticId,
        ) to
            memberRows(
                dsl,
                """
                select p.ordinality::int as party_no,
                       m.value->>'slot' as slot,
                       (m.value->>'studentId')::int as student_id,
                       (m.value->>'assist')::boolean as assist,
                       case
                         when m.value->'spec'->>'weaponStar' is null
                           then case when (m.value->'spec'->>'star')::int between 1 and 5
                                     then (m.value->'spec'->>'star')::int end
                         when (m.value->'spec'->>'weaponStar')::int between 1 and 4
                           then (m.value->'spec'->>'weaponStar')::int + 5
                       end as grade
                from tactics t
                cross join lateral jsonb_array_elements(t.document->'parties') with ordinality as p(value, ordinality)
                cross join lateral jsonb_array_elements(p.value->'members') as m(value)
                where t.id = ?
                order by party_no, slot
                """.trimIndent(),
                tacticId,
            )

    /** Fails unless the stored summary is the one derived from the stored document. */
    fun assertSummaryMatchesDocument(
        dsl: DSLContext,
        tacticId: Long,
    ) {
        assertEquals(fromDocument(dsl, tacticId), stored(dsl, tacticId), "Party summary of tactic $tacticId")
    }

    private fun partyRows(
        dsl: DSLContext,
        sql: String,
        tacticId: Long,
    ): List<PartyRow> =
        dsl.fetch(sql, tacticId).map {
            PartyRow(it.get("party_no", Int::class.javaObjectType), it.get("composition_key", String::class.java))
        }

    private fun memberRows(
        dsl: DSLContext,
        sql: String,
        tacticId: Long,
    ): List<MemberRow> =
        dsl.fetch(sql, tacticId).map {
            MemberRow(
                it.get("party_no", Int::class.javaObjectType),
                it.get("slot", String::class.java),
                it.get("student_id", Int::class.javaObjectType),
                it.get("assist", Boolean::class.javaObjectType),
                it.get("grade", Int::class.javaObjectType),
            )
        }
}
