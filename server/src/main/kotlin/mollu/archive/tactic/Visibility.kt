package mollu.archive.tactic

import mollu.archive.tactic.document.CodeValue
import mollu.archive.tactic.document.codeValueOf

/** Who may read a tactic besides its author (spec 3.3). A new tactic is private. */
enum class Visibility(
    override val code: String,
) : CodeValue {
    PRIVATE("private"),
    LINK("link"),
    PUBLIC("public"),
    ;

    companion object {
        fun fromCode(code: String): Visibility? = codeValueOf<Visibility>(code)
    }
}
