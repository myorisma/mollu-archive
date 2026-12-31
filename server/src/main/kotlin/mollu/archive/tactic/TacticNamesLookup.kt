package mollu.archive.tactic

import mollu.archive.assets.AssetsProperties
import mollu.archive.basedata.AttackType
import mollu.archive.basedata.StudentExTag
import mollu.archive.basedata.TacticRole
import mollu.archive.basedata.exTags
import mollu.archive.jooq.tables.references.GIMMICKS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.STUDENT_EX_TAGS
import mollu.archive.tactic.document.Block
import mollu.archive.tactic.document.Target
import org.jooq.DSLContext

// The names a card's blocks point at, for the read of one tactic and the list's card preview.

/** The skill blocks' students and the student targets of skill and gimmick blocks. */
fun studentIdsOf(blocks: List<Block>): List<Int> =
    blocks.flatMap { block ->
        when (block) {
            is Block.Ex -> listOfNotNull(block.studentId, block.target.studentId(), block.secondTarget.studentId())
            is Block.Basic -> listOfNotNull(block.studentId, (block.target as? Target.Student)?.studentId)
            is Block.Copy -> listOfNotNull(block.studentId, (block.target as? Target.Student)?.studentId)
            is Block.Gimmick -> listOfNotNull((block.target as? Target.Student)?.studentId)
            is Block.Custom -> emptyList()
        }
    }

private fun Target?.studentId(): Int? = (this as? Target.Student)?.studentId

/** The gimmick blocks' gimmicks and the gimmick targets. */
fun gimmickIdsOf(blocks: List<Block>): List<Long> =
    blocks.mapNotNull { block ->
        when (block) {
            is Block.Gimmick -> block.gimmickId
            is Block.Ex -> (block.target as? Target.Gimmick)?.gimmickId
            is Block.Basic -> (block.target as? Target.Gimmick)?.gimmickId
            is Block.Copy -> (block.target as? Target.Gimmick)?.gimmickId
            is Block.Custom -> null
        }
    }

/** The EX step tags the `ex` blocks name. */
fun exTagIdsOf(blocks: List<Block>): List<Long> = blocks.mapNotNull { (it as? Block.Ex)?.exTagId }

/**
 * The student rows of [ids], in id order. Students gone from the source are kept (no
 * `source_missing_since` filter): an old tactic still shows their names, as `GET /students` still
 * lists them.
 */
fun DSLContext.tacticStudents(
    ids: Set<Int>,
    assets: AssetsProperties,
): List<TacticStudent> {
    if (ids.isEmpty()) return emptyList()
    return select(
        STUDENTS.ID,
        STUDENTS.NAME,
        STUDENTS.TACTIC_ROLE,
        STUDENTS.IMAGE_KEY,
        STUDENTS.FORM_NO,
        STUDENTS.ATTACK_TYPE,
        STUDENTS.HAS_UNIQUE_ITEM,
    ).from(STUDENTS)
        .where(STUDENTS.ID.`in`(ids))
        .orderBy(STUDENTS.ID.asc())
        .fetch { r ->
            TacticStudent(
                id = r.value1()!!,
                name = r.value2()!!,
                // The column check allows only known codes, so an unknown one is a broken database.
                tacticRole = r.value3()?.let { checkNotNull(TacticRole.fromCode(it)) { "Unknown tactic role: $it" } },
                imageUrl = assets.urlOf(r.value4()),
                formNo = r.value5()?.toInt(),
                attackType = checkNotNull(AttackType.fromCode(r.value6()!!)) { "Unknown attack type: ${r.value6()}" },
                hasUniqueItem = r.value7()!!,
            )
        }
}

/** The gimmick rows of [ids], in id order, switched-off ones included (spec 6.2). */
fun DSLContext.tacticGimmicks(ids: Set<Long>): List<TacticGimmick> {
    if (ids.isEmpty()) return emptyList()
    return select(GIMMICKS.ID, GIMMICKS.NAME, GIMMICKS.PLAYER_ACTION, GIMMICKS.ARROW_BEFORE, GIMMICKS.STUDENT_TARGET)
        .from(GIMMICKS)
        .where(GIMMICKS.ID.`in`(ids))
        .orderBy(GIMMICKS.ID.asc())
        .fetch { TacticGimmick(it.value1()!!, it.value2()!!, it.value3()!!, it.value4()!!, it.value5()!!) }
}

/**
 * The EX step tags of [ids], by student, then display order, switched-off ones included: a tactic
 * that uses one still shows its badge (spec 6.2, 8).
 */
fun DSLContext.tacticExTags(ids: Set<Long>): List<StudentExTag> {
    if (ids.isEmpty()) return emptyList()
    return exTags(STUDENT_EX_TAGS.ID.`in`(ids)).map { it.tag }
}
