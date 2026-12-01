package mollu.archive.tactic

import mollu.archive.jooq.tables.references.TACTIC_PARTIES
import mollu.archive.jooq.tables.references.TACTIC_PARTY_MEMBERS
import org.jooq.DSLContext
import org.springframework.stereotype.Component

/**
 * Writes a tactic's party summary (spec 6.2; plan step 6, section 6, save step 8) with jOOQ, on
 * the connection of the JPA transaction around it. The summary is derived data: each save throws
 * the old rows away and writes the new ones. Call it after the tactic row is flushed, so the row
 * is locked and its revision checked first (spec 10, step 6, note 5).
 */
@Component
class PartySummaryWriter(
    private val dsl: DSLContext,
) {
    fun replace(
        tacticId: Long,
        summaries: List<PartySummary>,
    ) {
        // The members go with their party (composite foreign key, on delete cascade).
        dsl.deleteFrom(TACTIC_PARTIES).where(TACTIC_PARTIES.TACTIC_ID.eq(tacticId)).execute()
        if (summaries.isEmpty()) return

        summaries
            .fold(
                dsl.insertInto(
                    TACTIC_PARTIES,
                    TACTIC_PARTIES.TACTIC_ID,
                    TACTIC_PARTIES.PARTY_NO,
                    TACTIC_PARTIES.COMPOSITION_KEY,
                ),
            ) { insert, party -> insert.values(tacticId, party.partyNo, party.compositionKey) }
            .execute()

        val members = summaries.flatMap { party -> party.members.map { party.partyNo to it } }
        if (members.isEmpty()) return
        members
            .fold(
                dsl.insertInto(
                    TACTIC_PARTY_MEMBERS,
                    TACTIC_PARTY_MEMBERS.TACTIC_ID,
                    TACTIC_PARTY_MEMBERS.PARTY_NO,
                    TACTIC_PARTY_MEMBERS.SLOT,
                    TACTIC_PARTY_MEMBERS.STUDENT_ID,
                    TACTIC_PARTY_MEMBERS.ASSIST,
                    TACTIC_PARTY_MEMBERS.GRADE,
                ),
            ) { insert, (partyNo, member) ->
                insert.values(
                    tacticId,
                    partyNo,
                    member.slot.code,
                    member.studentId,
                    member.assist,
                    member.grade?.toShort(),
                )
            }.execute()
    }
}
