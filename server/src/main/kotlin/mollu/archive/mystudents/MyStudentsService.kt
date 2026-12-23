package mollu.archive.mystudents

import mollu.archive.jooq.tables.records.MemberStudentsRecord
import mollu.archive.jooq.tables.references.MEMBER_STUDENTS
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.schedule.KST
import mollu.archive.security.AuthClock
import mollu.archive.tactic.TacticError
import mollu.archive.tactic.TacticReason
import mollu.archive.tactic.document.MemberSpec
import mollu.archive.tactic.document.Potential
import mollu.archive.tactic.document.SkillLevels
import mollu.archive.tactic.memberSpecErrors
import org.jooq.DSLContext
import org.jooq.Field
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.ZoneOffset

/** 내 학생 (my students plan 2–4; spec 8): a member's own rows, in jOOQ. */
@Service
class MyStudentsService(
    private val dsl: DSLContext,
    private val clock: AuthClock,
) {
    @Transactional(readOnly = true)
    fun list(memberId: Long): MyStudentsResponse =
        MyStudentsResponse(
            dsl
                .selectFrom(MEMBER_STUDENTS)
                .where(MEMBER_STUDENTS.USER_ID.eq(memberId))
                .orderBy(MEMBER_STUDENTS.STUDENT_ID)
                .fetch { MyStudent(it.studentId!!, it.spec(), it.recruitedOn, it.updatedAt!!.toInstant()) },
        )

    /** `PUT /me/students`: checks every row first, so a refused request saves nothing. */
    @Transactional
    fun upsert(
        memberId: Long,
        body: MyStudentsRequest,
    ): MyStudentsResponse {
        val ids = body.students.map { it.studentId }
        checkIds(ids)
        val uniqueItem = known(ids) { "/students/$it/studentId" }
        body.students.forEachIndexed { i, row ->
            val path = "/students/$i/spec"
            val noUniqueItem =
                TacticError(TacticReason.NO_UNIQUE_ITEM, "$path/uniqueItemTier")
                    .takeIf { row.spec.uniqueItemTier != null && uniqueItem[row.studentId] == false }
            (memberSpecErrors(row.spec, path) + listOfNotNull(noUniqueItem)).firstOrNull()?.let {
                throw MyStudentsException(MyStudentsError.INVALID_STUDENT_SPEC, it.path, it.reason.code)
            }
        }
        val at = clock.now().atOffset(ZoneOffset.UTC)
        if (ids.isNotEmpty()) {
            dsl
                .batch(
                    // In student order, so two writes of one member lock rows in the same order.
                    body.students.sortedBy { it.studentId }.map { row ->
                        val values = columns(row.spec) + (MEMBER_STUDENTS.UPDATED_AT to at)
                        // Left out keeps the date; null clears it.
                        val update =
                            row.recruitedOn?.let { values + (MEMBER_STUDENTS.RECRUITED_ON to it.orElse(null)) }
                                ?: values
                        dsl
                            .insertInto(MEMBER_STUDENTS)
                            .set(MEMBER_STUDENTS.USER_ID, memberId)
                            .set(MEMBER_STUDENTS.STUDENT_ID, row.studentId)
                            .set(MEMBER_STUDENTS.RECRUITED_ON, row.recruitedOn?.orElse(null))
                            .set(values)
                            .onConflict(MEMBER_STUDENTS.USER_ID, MEMBER_STUDENTS.STUDENT_ID)
                            .doUpdate()
                            .set(update)
                    },
                ).execute()
        }
        return list(memberId)
    }

    /** `POST /me/students/add`: a grey card's press and the NEW add (plan 4, 6). */
    @Transactional
    fun add(
        memberId: Long,
        body: MyStudentsAddRequest,
    ): MyStudentsResponse {
        val ids = body.studentIds
        checkIds(ids)
        known(body.studentIds) { "/studentIds/$it" }
        memberSpecErrors(EMPTY.copy(star = body.star), "").firstOrNull()?.let {
            throw MyStudentsException(MyStudentsError.INVALID_STUDENT_SPEC, it.path, it.reason.code)
        }
        val grades =
            dsl
                .select(STUDENTS.ID, STUDENTS.STAR_GRADE)
                .from(STUDENTS)
                .where(STUDENTS.ID.`in`(body.studentIds))
                .fetchMap({ it.value1()!! }, { it.value2() })
        val at = clock.now()
        val recruitedOn = body.recruitedOn ?: at.atOffset(KST).toLocalDate()
        if (ids.isNotEmpty()) {
            dsl
                .batch(
                    body.studentIds.sorted().map { id ->
                        dsl
                            .insertInto(MEMBER_STUDENTS)
                            .set(MEMBER_STUDENTS.USER_ID, memberId)
                            .set(MEMBER_STUDENTS.STUDENT_ID, id)
                            .set(MEMBER_STUDENTS.STAR, body.star?.toShort() ?: grades[id])
                            .set(MEMBER_STUDENTS.RECRUITED_ON, recruitedOn)
                            .set(MEMBER_STUDENTS.UPDATED_AT, at.atOffset(ZoneOffset.UTC))
                            .onConflictDoNothing()
                    },
                ).execute()
        }
        return list(memberId)
    }

    /** `POST /me/students/remove`: the selection mode's 빼기 (design standard 84.4); not owned is skipped. */
    @Transactional
    fun remove(
        memberId: Long,
        body: MyStudentsRemoveRequest,
    ): MyStudentsResponse {
        checkIds(body.studentIds)
        known(body.studentIds) { "/studentIds/$it" }
        dsl
            .deleteFrom(MEMBER_STUDENTS)
            .where(MEMBER_STUDENTS.USER_ID.eq(memberId), MEMBER_STUDENTS.STUDENT_ID.`in`(body.studentIds))
            .execute()
        return list(memberId)
    }

    @Transactional
    fun delete(
        memberId: Long,
        studentId: Int,
    ) {
        val deleted =
            dsl
                .deleteFrom(MEMBER_STUDENTS)
                .where(MEMBER_STUDENTS.USER_ID.eq(memberId), MEMBER_STUDENTS.STUDENT_ID.eq(studentId))
                .execute()
        if (deleted == 0) throw MyStudentsException(MyStudentsError.MY_STUDENT_NOT_FOUND)
    }

    private fun checkIds(ids: List<Int>) {
        if (ids.size > MAX || ids.toSet().size != ids.size) throw MyStudentsException(MyStudentsError.INVALID_STUDENTS)
    }

    /** Whether each student has a 애용품; the first unknown one is refused at [pathOf] its index. */
    private fun known(
        ids: List<Int>,
        pathOf: (Int) -> String,
    ): Map<Int, Boolean> {
        val found =
            dsl
                .select(STUDENTS.ID, STUDENTS.HAS_UNIQUE_ITEM)
                .from(STUDENTS)
                .where(STUDENTS.ID.`in`(ids))
                .fetchMap({ it.value1()!! }, { it.value2()!! })
        ids.indexOfFirst { it !in found }.takeIf { it >= 0 }?.let {
            throw MyStudentsException(MyStudentsError.STUDENT_NOT_FOUND, pathOf(it))
        }
        return found
    }

    private fun columns(spec: MemberSpec): Map<Field<*>, Any?> {
        val tiers = spec.equipmentTiers.orEmpty()
        return mapOf(
            MEMBER_STUDENTS.LEVEL to spec.level?.toShort(),
            MEMBER_STUDENTS.STAR to spec.star?.toShort(),
            MEMBER_STUDENTS.WEAPON_STAR to spec.weaponStar?.toShort(),
            MEMBER_STUDENTS.WEAPON_LEVEL to spec.weaponLevel?.toShort(),
            MEMBER_STUDENTS.SKILL_EX to spec.skills?.ex?.toShort(),
            MEMBER_STUDENTS.SKILL_BASIC to spec.skills?.basic?.toShort(),
            MEMBER_STUDENTS.SKILL_ENHANCED to spec.skills?.enhanced?.toShort(),
            MEMBER_STUDENTS.SKILL_SUB to spec.skills?.sub?.toShort(),
            MEMBER_STUDENTS.EQUIPMENT_TIER1 to tiers.getOrNull(0)?.toShort(),
            MEMBER_STUDENTS.EQUIPMENT_TIER2 to tiers.getOrNull(1)?.toShort(),
            MEMBER_STUDENTS.EQUIPMENT_TIER3 to tiers.getOrNull(2)?.toShort(),
            MEMBER_STUDENTS.UNIQUE_ITEM_TIER to spec.uniqueItemTier?.toShort(),
            MEMBER_STUDENTS.BOND_RANK to spec.bondRank?.toShort(),
            MEMBER_STUDENTS.POTENTIAL_MAX_HP to spec.potential?.maxHp?.toShort(),
            MEMBER_STUDENTS.POTENTIAL_ATTACK to spec.potential?.attack?.toShort(),
            MEMBER_STUDENTS.POTENTIAL_HEALING to spec.potential?.healing?.toShort(),
        )
    }

    private fun MemberStudentsRecord.spec(): MemberSpec {
        val skills =
            SkillLevels(skillEx?.toInt(), skillBasic?.toInt(), skillEnhanced?.toInt(), skillSub?.toInt())
        val potential = Potential(potentialMaxHp?.toInt(), potentialAttack?.toInt(), potentialHealing?.toInt())
        return MemberSpec(
            level = level?.toInt(),
            star = star?.toInt(),
            weaponStar = weaponStar?.toInt(),
            weaponLevel = weaponLevel?.toInt(),
            skills = skills.takeUnless { it == EMPTY_SKILLS },
            equipmentTiers =
                listOfNotNull(
                    equipmentTier1,
                    equipmentTier2,
                    equipmentTier3,
                ).map { it.toInt() }.ifEmpty { null },
            uniqueItemTier = uniqueItemTier?.toInt(),
            bondRank = bondRank?.toInt(),
            potential = potential.takeUnless { it == EMPTY_POTENTIAL },
        )
    }

    private companion object {
        /** Students per request: above the whole roster (274 in 2026-12), and it bounds one request. */
        const val MAX = 500
        val EMPTY = MemberSpec(null, null, null, null, null, null, null, null, null)
        val EMPTY_SKILLS = SkillLevels(null, null, null, null)
        val EMPTY_POTENTIAL = Potential(null, null, null)
    }
}
