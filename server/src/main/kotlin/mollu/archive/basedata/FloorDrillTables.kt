package mollu.archive.basedata

import mollu.archive.basedata.schaledb.FloorDrillList
import mollu.archive.basedata.schaledb.SchaleDbDrillStep
import mollu.archive.basedata.schaledb.SchaleDbMultiFloorRaid
import mollu.archive.jooq.tables.references.MULTI_FLOOR_RAIDS
import mollu.archive.jooq.tables.references.MULTI_FLOOR_RAID_SECTIONS
import mollu.archive.jooq.tables.references.MULTI_FLOOR_RAID_SKILLS
import mollu.archive.jooq.tables.references.OPERATION_FLAGS
import mollu.archive.jooq.tables.references.TIME_ATTACK_STEPS
import mollu.archive.jooq.tables.references.TIME_ATTACK_STEP_RULES
import org.jooq.DSLContext
import org.jooq.Query

/** The [GAME_TEXT_HIDDEN] scope of the 종합전술시험 rule descriptions (V95; spec 11.1). */
const val DRILL_RULES_SCOPE = "drill_rules"

/**
 * The tables of the 제약해제결전 and 종합전술시험 boss pages (V95). Each replace makes the stored rows
 * SchaleDB's list: a listed ID is written again, an ID gone from the list is deleted, and an ID that
 * did not read keeps its rows.
 */
internal class FloorDrillTables(
    private val dsl: DSLContext,
) {
    fun drillRulesHidden(): Boolean =
        dsl.fetchExists(
            OPERATION_FLAGS,
            OPERATION_FLAGS.FLAG.eq(GAME_TEXT_HIDDEN).and(OPERATION_FLAGS.SCOPE.eq(DRILL_RULES_SCOPE)),
        )

    /** Without [withSkills] (`boss_skills` taken down) no skill is written. */
    fun replaceMultiFloorRaids(
        list: FloorDrillList<SchaleDbMultiFloorRaid>,
        withSkills: Boolean,
    ) {
        val r = MULTI_FLOOR_RAIDS
        val stored =
            dsl
                .select(r.RAID_ID)
                .from(r)
                .fetch { it.value1()!! }
                .toSet()
        val gone = stored - list.unread
        if (gone.isNotEmpty()) dsl.deleteFrom(r).where(r.RAID_ID.`in`(gone)).execute()
        val s = MULTI_FLOOR_RAID_SECTIONS
        val k = MULTI_FLOOR_RAID_SKILLS
        val queries = mutableListOf<Query>()
        for (raid in list.items.values) {
            queries +=
                dsl
                    .insertInto(r)
                    .set(r.RAID_ID, raid.id)
                    .set(r.BOSS_KEY, raid.bossKey)
                    .set(r.NAME, raid.name)
                    .set(r.ARMOR_TYPE, raid.armorType.code)
                    .set(r.TERRAIN, raid.terrain.code)
            raid.sections.forEachIndexed { at, section ->
                queries +=
                    dsl
                        .insertInto(s)
                        .set(s.RAID_ID, raid.id)
                        .set(s.POSITION, at.toShort())
                        .set(s.FROM_FLOOR, section.fromFloor.toShort())
                        .set(s.TO_FLOOR, section.toFloor.toShort())
                        .set(s.MIN_LEVEL, section.minLevel.toShort())
                        .set(s.MAX_LEVEL, section.maxLevel.toShort())
                        .set(s.ATTACK_TYPE, section.attackType.code)
                if (!withSkills) return@forEachIndexed
                section.skills.forEachIndexed { position, skill ->
                    queries +=
                        dsl
                            .insertInto(k)
                            .set(k.RAID_ID, raid.id)
                            .set(k.SECTION, at.toShort())
                            .set(k.POSITION, position.toShort())
                            .set(k.NAME, skill.name)
                            .set(k.DESCRIPTION, skill.description)
                            .set(k.KIND, skill.kind?.code)
                            .set(k.ICON, skill.icon)
                }
            }
        }
        if (queries.isNotEmpty()) dsl.batch(queries).execute()
    }

    fun clearMultiFloorRaidSkills() {
        dsl.deleteFrom(MULTI_FLOOR_RAID_SKILLS).execute()
    }

    /** Without [withDescriptions] (`drill_rules` taken down) the rules keep name and icon only. */
    fun replaceDrillSteps(
        list: FloorDrillList<List<SchaleDbDrillStep>>,
        withDescriptions: Boolean,
    ) {
        val t = TIME_ATTACK_STEPS
        val stored =
            dsl
                .selectDistinct(t.TIME_ATTACK_ID)
                .from(t)
                .fetch { it.value1()!! }
                .toSet()
        val gone = stored - list.unread
        if (gone.isNotEmpty()) dsl.deleteFrom(t).where(t.TIME_ATTACK_ID.`in`(gone)).execute()
        val u = TIME_ATTACK_STEP_RULES
        val queries = mutableListOf<Query>()
        for ((id, steps) in list.items) {
            for (step in steps) {
                queries +=
                    dsl
                        .insertInto(t)
                        .set(t.TIME_ATTACK_ID, id)
                        .set(t.STEP, step.step.toShort())
                        .set(t.ENEMY_LEVEL, step.level.toShort())
                        .set(t.BATTLE_SECONDS, step.battleSeconds)
                step.rules.forEachIndexed { at, rule ->
                    queries +=
                        dsl
                            .insertInto(u)
                            .set(u.TIME_ATTACK_ID, id)
                            .set(u.STEP, step.step.toShort())
                            .set(u.POSITION, at.toShort())
                            .set(u.NAME, rule.name)
                            .set(u.ICON, rule.icon)
                            .set(u.DESCRIPTION, rule.description.takeIf { withDescriptions })
                }
            }
        }
        if (queries.isNotEmpty()) dsl.batch(queries).execute()
    }

    fun clearDrillRuleDescriptions() {
        dsl
            .update(TIME_ATTACK_STEP_RULES)
            .setNull(TIME_ATTACK_STEP_RULES.DESCRIPTION)
            .where(TIME_ATTACK_STEP_RULES.DESCRIPTION.isNotNull)
            .execute()
    }
}
