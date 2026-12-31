package mollu.archive.tactic

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.tactic.document.Block
import mollu.archive.tactic.document.CURRENT_SCHEMA_VERSION
import mollu.archive.tactic.document.MemberSpec
import mollu.archive.tactic.document.Slot
import mollu.archive.tactic.document.Step
import mollu.archive.tactic.document.TacticDocument
import mollu.archive.tactic.document.TacticJson
import mollu.archive.tactic.document.Target
import mollu.archive.tactic.document.Timing
import org.springframework.stereotype.Component
import java.math.BigDecimal
import java.net.URI
import java.net.URISyntaxException

/** The boss conditions, fixed when a tactic is made (spec 6.5, plan step 6, decision 2). */
data class BossConditions(
    val bossKey: String,
    val content: Content,
    val terrain: Terrain,
    val armorType: ArmorType,
    val difficulty: Difficulty,
)

/**
 * The publish condition of a tactic that is not private (spec 6.5): a title, and a party with a
 * student. The paths are the save body's, for a save and for a visibility change alike: the
 * latter checks the saved content, which the screen knows by those paths.
 */
fun publishConditionErrors(
    title: String,
    hasStudents: Boolean,
): List<TacticError> =
    listOfNotNull(
        TacticError(TacticReason.PUBLISH_CONDITION_UNMET, "/tactic/title").takeIf { title.isBlank() },
        TacticError(TacticReason.PUBLISH_CONDITION_UNMET, "/tactic/document/parties").takeIf { !hasStudents },
    )

/**
 * The checks of spec 6.5 that come after the strict mapper (plan step 6, section 6). The mapper
 * already refused unknown kinds and properties, loose values and repeated keys (6.5-1, 10, 11);
 * this checks the rest and collects every error, at most [TacticLimits.ERRORS], each with the
 * JSON Pointer of its field from the root of the request body.
 *
 * Base data and gimmicks come from [TacticReferences], a few queries per request.
 */
@Component
class TacticValidator(
    private val references: TacticReferences,
) {
    /**
     * `POST /tactics`: the boss conditions at the root of the body (6.5-4, 6.5-5) and the optional
     * title, with the save's title rules.
     */
    fun validateCreate(request: CreateTacticRequest): List<TacticError> {
        val errors = Errors()
        request.title?.let { text(it, "/title", TacticLimits.TITLE, multiline = false, errors) }
        checkBoss(
            BossConditions(request.bossKey, request.content, request.terrain, request.armorType, request.difficulty),
            "",
            errors,
        )
        return errors.result()
    }

    /**
     * `PUT /tactics/{publicId}`: the whole content, under `/tactic` of the body. A tactic shared by
     * link or in public must keep the publish condition (a title and a party with a student).
     */
    fun validateSave(
        tactic: TacticContent,
        visibility: Visibility,
    ): List<TacticError> {
        val errors = Errors()
        val root = "/tactic"
        val conditions =
            BossConditions(tactic.bossKey, tactic.content, tactic.terrain, tactic.armorType, tactic.difficulty)

        text(tactic.title, "$root/title", TacticLimits.TITLE, multiline = false, errors)
        text(tactic.description, "$root/description", TacticLimits.DESCRIPTION, multiline = true, errors)
        tactic.videoUrl?.let { videoUrl(it, "$root/videoUrl", errors) }
        // Free text ("4006+", spec 6.5): shown as written, with no range.
        tactic.score?.let { text(it, "$root/score", TacticLimits.SCORE, multiline = false, errors) }
        tactic.clearTime?.let { text(it, "$root/clearTime", TacticLimits.CLEAR_TIME, multiline = false, errors) }

        checkBoss(conditions, root, errors)
        tactic.seasonId?.let { checkSeason(it, conditions, root, errors) }
        DocumentCheck(tactic.document, conditions.bossKey, "$root/document", errors).run()

        if (visibility != Visibility.PRIVATE) {
            val hasStudents = tactic.document.parties.any { it.members.isNotEmpty() }
            publishConditionErrors(tactic.title, hasStudents).forEach { errors.add(it.reason, it.path) }
        }
        return errors.result()
    }

    // ---- boss and season (6.5-4 to 6.5-6) ----

    private fun checkBoss(
        conditions: BossConditions,
        root: String,
        errors: Errors,
    ) {
        // A key that cannot go into a query parameter is no boss either.
        if (!TacticText.isAllowed(conditions.bossKey, multiline = false)) {
            errors.add(TacticReason.INVALID_TEXT, "$root/bossKey")
            return
        }
        val boss = references.boss(conditions.bossKey)
        if (boss == null) {
            errors.add(TacticReason.UNKNOWN_BOSS, "$root/bossKey")
            return
        }
        if (!boss.supports(conditions.content)) errors.add(TacticReason.CONTENT_NOT_FOR_BOSS, "$root/content")
        if (conditions.terrain !in boss.terrains) errors.add(TacticReason.TERRAIN_NOT_FOR_BOSS, "$root/terrain")
        if (conditions.content == Content.TOTAL_ASSAULT && conditions.armorType != boss.armorType) {
            errors.add(TacticReason.ARMOR_TYPE_NOT_BOSS_ARMOR, "$root/armorType")
        }

        // The higher of the two regions, so that a Japanese tactic can be written ahead (6.5-5).
        val released = listOfNotNull(boss.maxDifficultyJp, boss.maxDifficultyGlobal).maxOrNull()
        if (released == null) {
            errors.add(TacticReason.BOSS_NOT_RELEASED, "$root/difficulty")
            return
        }
        // A grand assault goes up to torment at most.
        val highest =
            if (conditions.content == Content.GRAND_ASSAULT) minOf(released, Difficulty.TORMENT) else released
        if (conditions.difficulty > highest) errors.add(TacticReason.DIFFICULTY_TOO_HIGH, "$root/difficulty")
    }

    private fun checkSeason(
        seasonId: Long,
        conditions: BossConditions,
        root: String,
        errors: Errors,
    ) {
        val season = references.season(seasonId)
        if (season == null) {
            errors.add(TacticReason.UNKNOWN_SEASON, "$root/seasonId")
            return
        }
        // A global row with a Japanese partner is that merged season too, but the tag names the
        // Japanese row; the screen only ever has that one (6.5-6).
        if (!season.representative) {
            errors.add(TacticReason.SEASON_NOT_REPRESENTATIVE, "$root/seasonId")
            return
        }
        val matches =
            season.bossKey == conditions.bossKey &&
                season.content == conditions.content &&
                season.terrain == conditions.terrain &&
                (conditions.content != Content.GRAND_ASSAULT || conditions.armorType in season.armorTypes)
        if (!matches) errors.add(TacticReason.SEASON_MISMATCH, "$root/seasonId")
    }

    // ---- the document (6.5-1 to 6.5-3, 6.5-8, 6.5-9, 6.5-12) ----

    private inner class DocumentCheck(
        private val document: TacticDocument,
        private val bossKey: String,
        private val root: String,
        private val errors: Errors,
    ) {
        private val ids = HashSet<String>()
        private val studentRefs = mutableListOf<Pair<Int, String>>()
        private val gimmickRefs = mutableListOf<Pair<Long, String>>()

        /** An `ex` block's tag, its student and the path of `exTagId`. */
        private val exTagRefs = mutableListOf<Triple<Long, Int, String>>()

        /** An `ex` block with a `secondTarget`, and the block's path. */
        private val secondTargets = mutableListOf<Pair<Block.Ex, String>>()

        /** A gimmick block's target, with its gimmick, its party's members and the block's path. */
        private val gimmickTargets = mutableListOf<GimmickTargetRef>()

        /** The students of the party being checked, for its gimmick blocks' targets. */
        private var members: Set<Int> = emptySet()

        /** A member with a `uniqueItemTier`: its student and the path of the tier. */
        private val uniqueItemRefs = mutableListOf<Pair<Int, String>>()

        /** The students the document points at, found by [resolveReferences]. */
        private var students: Map<Int, StudentReference> = emptyMap()

        fun run() {
            if (document.schemaVersion != CURRENT_SCHEMA_VERSION) {
                errors.add(TacticReason.UNSUPPORTED_SCHEMA_VERSION, "$root/schemaVersion")
            }
            // Measured in the shape jsonb gives back, so that it reads back (section 4).
            if (TacticJson.storedLength(TacticJson.mapper.valueToTree(document)) > TacticLimits.DOCUMENT_LENGTH) {
                errors.add(TacticReason.TOO_LARGE, root)
            }
            count(document.parties.size, TacticLimits.PARTIES, "$root/parties")
            document.parties.forEachIndexed { index, _ -> party(index) }
            resolveReferences()
            composition()
        }

        private fun party(index: Int) {
            val party = document.parties[index]
            val path = "$root/parties/$index"
            party.name?.let { text(it, "$path/name", TacticLimits.PARTY_NAME, multiline = false, errors) }
            party.clearTime?.let { text(it, "$path/clearTime", TacticLimits.CLEAR_TIME, multiline = false, errors) }

            val slots = HashSet<Slot>()
            party.members.forEachIndexed { m, member ->
                val memberPath = "$path/members/$m"
                if (!slots.add(member.slot)) errors.add(TacticReason.DUPLICATE_SLOT, "$memberPath/slot")
                studentRefs += member.studentId to "$memberPath/studentId"
                member.spec?.let { spec(it, member.studentId, "$memberPath/spec") }
            }

            val memberIds = party.members.map { it.studentId }.toSet()
            members = memberIds
            party.startSkills.forEachIndexed { s, studentId ->
                if (studentId !in memberIds) errors.add(TacticReason.START_SKILL_NOT_MEMBER, "$path/startSkills/$s")
            }
            party.startHp?.let { hp ->
                hp.bars?.let { decimal(it, null, "$path/startHp/bars") }
                hp.man?.let { decimal(it, null, "$path/startHp/man") }
            }
            // Required on save for a party with a student; drafts and stored documents without it still read.
            if (party.members.isNotEmpty() && (party.startHp?.bars == null || party.startHp.man == null)) {
                errors.add(TacticReason.START_HP_REQUIRED, "$path/startHp")
            }

            count(party.steps.size, TacticLimits.STEPS_PER_PARTY, "$path/steps")
            party.steps.forEachIndexed { s, step -> step(step, "$path/steps/$s") }
        }

        private fun spec(
            spec: MemberSpec,
            studentId: Int,
            path: String,
        ) {
            // Whether the student has a unique item is known after resolveReferences.
            if (spec.uniqueItemTier != null) uniqueItemRefs += studentId to "$path/uniqueItemTier"

            memberSpecErrors(spec, path).forEach { errors.add(it.reason, it.path) }
        }

        private fun step(
            step: Step,
            path: String,
        ) {
            id(step.id, "$path/id")
            when (step) {
                is Step.Divider -> {
                    text(step.label, "$path/label", TacticLimits.LABEL, multiline = false, errors)
                }

                is Step.Card -> {
                    timing(step.timing, "$path/timing")
                    step.memo?.let { text(it, "$path/memo", TacticLimits.MEMO, multiline = true, errors) }
                    count(step.blocks.size, TacticLimits.BLOCKS_PER_CARD, "$path/blocks")
                    step.blocks.forEachIndexed { b, block -> block(block, "$path/blocks/$b") }
                }
            }
        }

        private fun timing(
            timing: Timing,
            path: String,
        ) {
            when (timing) {
                is Timing.Cost -> {
                    decimal(timing.value, TacticLimits.MAX_COST, "$path/value")
                }

                is Timing.TimeRemaining -> {
                    if (!TIME_REMAINING.matches(timing.value)) {
                        errors.add(TacticReason.INVALID_TIME_REMAINING, "$path/value")
                    }
                }

                Timing.Auto, Timing.Immediate, Timing.None -> {}
            }
        }

        private fun block(
            block: Block,
            path: String,
        ) {
            id(block.id, "$path/id")
            when (block) {
                is Block.Ex -> {
                    skill(block.studentId, block.variant, block.target, path)
                    block.exTagId?.let { exTagRefs += Triple(it, block.studentId, "$path/exTagId") }
                    block.secondTarget?.let { second ->
                        if (second is Target.Student) studentRefs += second.studentId to "$path/secondTarget/studentId"
                        secondTargets += block to path
                    }
                }

                is Block.Basic -> {
                    skill(block.studentId, block.variant, block.target, path)
                }

                is Block.Copy -> {
                    skill(block.studentId, null, block.target, path)
                }

                is Block.Gimmick -> {
                    gimmickRefs += block.gimmickId to "$path/gimmickId"
                    block.target?.let { target ->
                        if (target is Target.Student) studentRefs += target.studentId to "$path/target/studentId"
                        gimmickTargets += GimmickTargetRef(block.gimmickId, target, members, path)
                    }
                }

                is Block.Custom -> {
                    text(block.label, "$path/label", TacticLimits.LABEL, multiline = false, errors)
                }
            }
        }

        private fun skill(
            studentId: Int,
            variant: String?,
            target: Target?,
            path: String,
        ) {
            studentRefs += studentId to "$path/studentId"
            variant?.let { text(it, "$path/variant", TacticLimits.VARIANT, multiline = false, errors) }
            when (target) {
                null, Target.Boss -> {}

                is Target.Student -> {
                    studentRefs += target.studentId to "$path/target/studentId"
                }

                is Target.Gimmick -> {
                    gimmickRefs += target.gimmickId to "$path/target/gimmickId"
                }

                is Target.Custom -> {
                    text(target.label, "$path/target/label", TacticLimits.LABEL, multiline = false, errors)
                }
            }
        }

        /** Format, and unique among all steps and blocks of the document (6.5-9). */
        private fun id(
            id: String,
            path: String,
        ) {
            if (!ID.matches(id)) {
                errors.add(TacticReason.INVALID_ID, path)
            } else if (!ids.add(id)) {
                errors.add(TacticReason.DUPLICATE_ID, path)
            }
        }

        /**
         * A cost or a starting HP: at least 0, at most 3 decimal places and 20 characters without an
         * exponent, so that jsonb's plain notation reads back under the parser's number limit
         * (section 4 "숫자와 jsonb"). A cost is also at most 11.
         */
        private fun decimal(
            value: BigDecimal,
            max: BigDecimal?,
            path: String,
        ) {
            val inRange =
                value.signum() >= 0 &&
                    value.scale() <= TacticLimits.DECIMAL_SCALE &&
                    TacticJson.plainLength(value) <= TacticLimits.DECIMAL_PLAIN_LENGTH &&
                    (max == null || value <= max)
            if (!inRange) errors.add(TacticReason.NUMBER_OUT_OF_RANGE, path)
        }

        private fun count(
            size: Int,
            limit: Int,
            path: String,
        ) {
            if (size > limit) errors.add(TacticReason.TOO_MANY, path)
        }

        /**
         * 6.5-2: one query each for the students, the gimmicks and the EX step tags of the whole
         * document. A tag must be the block's student's; a switched-off one is fine, as a gimmick.
         * Only a student with a unique item may have a `uniqueItemTier`.
         */
        private fun resolveReferences() {
            students = references.students(studentRefs.map { it.first }.toSet())
            studentRefs.forEach { (id, path) ->
                if (id !in students) errors.add(TacticReason.UNKNOWN_STUDENT, path)
            }
            uniqueItemRefs.forEach { (id, path) ->
                if (students[id]?.hasUniqueItem == false) errors.add(TacticReason.NO_UNIQUE_ITEM, path)
            }
            val gimmicks = references.gimmicks(gimmickRefs.map { it.first }.toSet())
            gimmickRefs.forEach { (id, path) ->
                val gimmick = gimmicks[id]
                when {
                    gimmick == null -> {
                        errors.add(TacticReason.UNKNOWN_GIMMICK, path)
                    }

                    gimmick.bossKey != null && gimmick.bossKey != bossKey -> {
                        errors.add(TacticReason.GIMMICK_OF_OTHER_BOSS, path)
                    }
                }
            }
            // A target only on a gimmick with the student target flag, and only a member of the party
            // (from 2026-12-15). An unknown gimmick or student is named once, above.
            gimmickTargets.forEach { (gimmickId, target, members, path) ->
                val gimmick = gimmicks[gimmickId] ?: return@forEach
                when {
                    !gimmick.studentTarget || target !is Target.Student -> {
                        errors.add(TacticReason.GIMMICK_TARGET_NOT_ALLOWED, "$path/target")
                    }

                    target.studentId in students && target.studentId !in members -> {
                        errors.add(TacticReason.GIMMICK_TARGET_NOT_MEMBER, "$path/target/studentId")
                    }
                }
            }
            val exTags = references.exTags(exTagRefs.map { it.first }.toSet())
            exTagRefs.forEach { (id, studentId, path) ->
                if (exTags[id]?.studentId != studentId) errors.add(TacticReason.UNKNOWN_EX_TAG, path)
            }
            // A second target only beside a student target, on a tag that takes two (spec 6.3, from
            // 2026-12-28), and two students: two forms of one are one ([sameStudent], spec 6.3). A
            // tag that is not the block's own is named once, above.
            val same = sameStudent()
            secondTargets.forEach { (block, path) ->
                val tag = block.exTagId?.let { exTags[it] }
                val first = block.target
                val second = block.secondTarget
                when {
                    block.exTagId != null && tag?.studentId != block.studentId -> {}

                    tag?.targetCount != 2 || first !is Target.Student || second !is Target.Student -> {
                        errors.add(TacticReason.SECOND_TARGET_NOT_ALLOWED, "$path/secondTarget")
                    }

                    same(first.studentId) == same(second.studentId) -> {
                        errors.add(TacticReason.SECOND_TARGET_SAME, "$path/secondTarget")
                    }
                }
            }
        }

        /**
         * The composition rules, checked in game (spec 6.5; plan step 8, section 3.5), refused
         * rather than warned about since step 8: one assist in the tactic, a student once in a
         * party (the assist included), an own student in one party, and the start skills. In the two
         * student rules the two forms of a student with two forms are one student ([sameStudent]).
         * The screen keeps the same rules (`web/src/tactic/editor/rules.ts`, which pairs the forms
         * by `GET /students` linkedStudentId); the cases of `tactic/composition-rules.json` in the
         * server's test resources, pair cases and their links included, hold both to them.
         */
        private fun composition() {
            val same = sameStudent()
            var assists = 0
            // Own students (not assists) of the parties before this one, by [same].
            val ownInEarlierParties = HashSet<Int>()
            document.parties.forEachIndexed { p, party ->
                val path = "$root/parties/$p"
                val inThisParty = HashSet<Int>()
                val reportedInTwoParties = HashSet<Int>()
                party.members.forEachIndexed { m, member ->
                    val memberPath = "$path/members/$m"
                    // One assist in the whole tactic: every one after the first is refused.
                    if (member.assist && ++assists > TacticLimits.ASSISTS_PER_TACTIC) {
                        errors.add(TacticReason.MULTIPLE_ASSISTS, "$memberPath/assist")
                    }
                    // The assist cannot be one of the party's own students either.
                    val student = same(member.studentId)
                    if (!inThisParty.add(student)) {
                        errors.add(TacticReason.STUDENT_TWICE_IN_PARTY, "$memberPath/studentId")
                    }
                    // An own student plays in one party of a challenge. The assist may be another
                    // party's own student.
                    if (!member.assist &&
                        student in ownInEarlierParties &&
                        reportedInTwoParties.add(student)
                    ) {
                        errors.add(TacticReason.STUDENT_IN_TWO_PARTIES, "$memberPath/studentId")
                    }
                }
                ownInEarlierParties += party.members.filterNot { it.assist }.map { same(it.studentId) }

                if (party.startSkills.size > TacticLimits.START_SKILLS) {
                    errors.add(TacticReason.TOO_MANY_START_SKILLS, "$path/startSkills")
                }
                val started = HashSet<Int>()
                party.startSkills.forEachIndexed { s, studentId ->
                    if (!started.add(studentId)) errors.add(TacticReason.DUPLICATE_START_SKILL, "$path/startSkills/$s")
                }
            }
        }

        /**
         * One key for both forms of a student with two forms (spec 6.5): the lower of the two IDs,
         * so that the two forms count as one student. A link written on one form alone is enough.
         */
        private fun sameStudent(): (Int) -> Int {
            val other = HashMap<Int, Int>()
            students.values.forEach { student ->
                val linked = student.linkedStudentId ?: return@forEach
                other[student.id] = linked
                other.putIfAbsent(linked, student.id)
            }
            return { id -> minOf(id, other[id] ?: id) }
        }
    }

    // ---- shared field rules ----

    private fun text(
        value: String,
        path: String,
        maxLength: Int,
        multiline: Boolean,
        errors: Errors,
    ) {
        if (!TacticText.isAllowed(value, multiline)) errors.add(TacticReason.INVALID_TEXT, path)
        if (TacticText.length(value) > maxLength) errors.add(TacticReason.TOO_LONG, path)
    }

    /** One line, at most [TacticLimits.VIDEO_URL], and an http or https address with a host. */
    private fun videoUrl(
        value: String,
        path: String,
        errors: Errors,
    ) {
        text(value, path, TacticLimits.VIDEO_URL, multiline = false, errors)
        val uri =
            try {
                URI(value)
            } catch (_: URISyntaxException) {
                null
            }
        val scheme = uri?.scheme?.lowercase()
        // java.net.URI leaves the host null for a non-ASCII host (한글.kr) or one with an underscore
        // and keeps the authority as registry-based; the host is then read from the authority.
        val host = uri?.host ?: uri?.rawAuthority?.substringAfterLast('@')?.substringBefore(':')
        if (uri == null || (scheme != "http" && scheme != "https") || host.isNullOrEmpty()) {
            errors.add(TacticReason.INVALID_VIDEO_URL, path)
        }
    }

    /** Collects errors in the order found and keeps the first [TacticLimits.ERRORS]. */
    private class Errors {
        private val list = mutableListOf<TacticError>()

        fun add(
            reason: TacticReason,
            path: String,
        ) {
            list += TacticError(reason, path)
        }

        fun result(): List<TacticError> = list.take(TacticLimits.ERRORS)
    }

    companion object {
        /** Lowercase letters, digits and hyphens, 1 to 36 characters: `crypto.randomUUID()` fits (6.3). */
        val ID = Regex("^[a-z0-9-]{1,36}$")

        /** `mm:ss.SSS`, seconds 00 to 59 (6.3). */
        val TIME_REMAINING = Regex("^[0-9]{2}:[0-5][0-9]\\.[0-9]{3}$")
    }
}

/** A gimmick block's [target], its [gimmickId], the students of its party and the block's path. */
private data class GimmickTargetRef(
    val gimmickId: Long,
    val target: Target,
    val members: Set<Int>,
    val path: String,
)

/**
 * The member spec ranges of spec 6.5 (plan step 9, section 3.1), each error at [path] plus its field.
 * 내 학생 checks its values with the same (my students plan 2). Whether the student has a unique
 * item is the caller's.
 */
fun memberSpecErrors(
    spec: MemberSpec,
    path: String,
): List<TacticError> {
    val errors = mutableListOf<TacticError>()

    fun range(
        value: Int?,
        min: Int,
        max: Int,
        name: String,
    ) {
        if (value != null && value !in min..max) errors += TacticError(TacticReason.NUMBER_OUT_OF_RANGE, "$path/$name")
    }
    range(spec.level, TacticLimits.LEVEL_MIN, TacticLimits.LEVEL_MAX, "level")
    range(spec.star, TacticLimits.STAR_MIN, TacticLimits.STAR_MAX, "star")
    range(spec.weaponStar, TacticLimits.WEAPON_STAR_MIN, TacticLimits.WEAPON_STAR_MAX, "weaponStar")
    range(spec.weaponLevel, TacticLimits.WEAPON_LEVEL_MIN, TacticLimits.WEAPON_LEVEL_MAX, "weaponLevel")
    range(spec.uniqueItemTier, TacticLimits.UNIQUE_ITEM_TIER_MIN, TacticLimits.UNIQUE_ITEM_TIER_MAX, "uniqueItemTier")
    range(spec.bondRank, TacticLimits.BOND_RANK_MIN, TacticLimits.BOND_RANK_MAX, "bondRank")
    spec.skills?.let {
        range(it.ex, TacticLimits.EX_SKILL_MIN, TacticLimits.EX_SKILL_MAX, "skills/ex")
        range(it.basic, TacticLimits.SKILL_MIN, TacticLimits.SKILL_MAX, "skills/basic")
        range(it.enhanced, TacticLimits.SKILL_MIN, TacticLimits.SKILL_MAX, "skills/enhanced")
        range(it.sub, TacticLimits.SKILL_MIN, TacticLimits.SKILL_MAX, "skills/sub")
    }
    spec.potential?.let {
        range(it.maxHp, TacticLimits.POTENTIAL_MIN, TacticLimits.POTENTIAL_MAX, "potential/maxHp")
        range(it.attack, TacticLimits.POTENTIAL_MIN, TacticLimits.POTENTIAL_MAX, "potential/attack")
        range(it.healing, TacticLimits.POTENTIAL_MIN, TacticLimits.POTENTIAL_MAX, "potential/healing")
    }
    spec.equipmentTiers?.let { tiers ->
        if (tiers.size >
            TacticLimits.EQUIPMENT_TIERS
        ) {
            errors += TacticError(TacticReason.TOO_MANY, "$path/equipmentTiers")
        }
        tiers.forEachIndexed { t, tier ->
            range(tier, TacticLimits.EQUIPMENT_TIER_MIN, TacticLimits.EQUIPMENT_TIER_MAX, "equipmentTiers/$t")
        }
    }
    return errors
}
