package mollu.archive.basedata

import mollu.archive.jooq.tables.references.STUDENT_EX_TAGS
import org.jooq.Condition
import org.jooq.DSLContext
import org.jooq.impl.DSL

// EX step tags (spec 6.2 `student_ex_tags`): the stages of one student's EX skill. The admins keep
// them; the import only seeds blank ones from SchaleDB and applies base-data/ex-tags.json.

/** What a tag is, which the screen draws as a two-letter badge (direction.md 4.2). */
enum class ExTagMark(
    override val code: String,
) : BaseDataCode {
    START("start"),
    CHARGE("charge"),
    MODE("mode"),
    DESIGNATE("designate"),
    BUFF("buff"),
    SUMMON("summon"),
    STRIKE("strike"),
    OTHER("other"),
    ;

    companion object {
        fun fromCode(code: String): ExTagMark? = codeOf<ExTagMark>(code)
    }
}

/** A mode tag's state: entering the mode (ON) or leaving it (OFF). */
enum class ExTagModeState(
    override val code: String,
) : BaseDataCode {
    ON("on"),
    OFF("off"),
    ;

    companion object {
        fun fromCode(code: String): ExTagModeState? = codeOf<ExTagModeState>(code)
    }
}

/**
 * One EX step tag as the screen gets it: in `GET /students` (enabled ones) and in the tactic
 * answers (the ones a document points at, switched-off ones included).
 */
data class StudentExTag(
    /** What a tactic's `ex` block names in `exTagId`. */
    val id: Long,
    /** The whole name, for the hidden text, the name bubble and the palette. */
    val name: String,
    val mark: ExTagMark,
    /** 1 to 9, or null. Never for a mode tag. */
    val number: Int?,
    /** Set for a mode tag only. */
    val modeState: ExTagModeState?,
    /** The admins' order within the student. */
    val order: Int,
    /** How many students the player picks with it: 1, or 2 where an `ex` block may have a `secondTarget`. */
    val targetCount: Int,
)

/** A [StudentExTag] with its student, as one query reads it. */
data class OwnedExTag(
    val studentId: Int,
    val tag: StudentExTag,
)

/**
 * The tags that match [condition], by student, then display order, then ID. The column checks
 * allow only known codes, so an unknown one is a broken database.
 */
fun DSLContext.exTags(condition: Condition = DSL.noCondition()): List<OwnedExTag> =
    select(
        STUDENT_EX_TAGS.ID,
        STUDENT_EX_TAGS.STUDENT_ID,
        STUDENT_EX_TAGS.NAME,
        STUDENT_EX_TAGS.MARK,
        STUDENT_EX_TAGS.NUMBER,
        STUDENT_EX_TAGS.MODE_STATE,
        STUDENT_EX_TAGS.DISPLAY_ORDER,
        STUDENT_EX_TAGS.TARGET_COUNT,
    ).from(STUDENT_EX_TAGS)
        .where(condition)
        .orderBy(STUDENT_EX_TAGS.STUDENT_ID.asc(), STUDENT_EX_TAGS.DISPLAY_ORDER.asc(), STUDENT_EX_TAGS.ID.asc())
        .fetch { r ->
            OwnedExTag(
                studentId = r.value2()!!,
                tag =
                    StudentExTag(
                        id = r.value1()!!,
                        name = r.value3()!!,
                        mark =
                            checkNotNull(
                                r.value4()?.let(ExTagMark::fromCode),
                            ) { "Unknown EX tag mark: ${r.value4()}" },
                        number = r.value5()?.toInt(),
                        modeState =
                            r.value6()?.let {
                                checkNotNull(ExTagModeState.fromCode(it)) { "Unknown EX tag mode state: $it" }
                            },
                        order = r.value7()!!,
                        targetCount = r.value8()!!.toInt(),
                    ),
            )
        }
