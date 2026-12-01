package mollu.archive.basedata

import java.text.Normalizer
import java.util.Locale

/** `student_aliases.source` (spec 6.2). */
enum class AliasSource(
    override val code: String,
) : BaseDataCode {
    /** The user rule: costume students' short names (spec 14.62). */
    RULE("rule"),

    /** SchaleDB `SearchTags`. */
    SCHALEDB("schaledb"),

    /** The alias file's exceptions ([StudentAliasFile]). */
    FILE("file"),
}

/** What the aliases need of one student: the effective name, and the SchaleDB fields if any. */
data class AliasStudent(
    val id: Int,
    val name: String,
    val devName: String? = null,
    val searchTags: List<String> = emptyList(),
)

/** One row of `student_aliases`. */
data class StudentAlias(
    val studentId: Int,
    val alias: String,
    val source: AliasSource,
    val enabled: Boolean,
)

/** A warning of the alias step; [studentId] is the warning's key. */
data class AliasWarning(
    val type: ImportWarningType,
    val studentId: Int,
    val message: String,
)

data class AliasBuild(
    /** By student ID; within a student rule, SchaleDB, then file aliases. */
    val rows: List<StudentAlias>,
    /** The skipped file lines first, then one [ImportWarningType.ALIAS_COLLISION] per alias. */
    val warnings: List<AliasWarning>,
)

/**
 * Builds the student aliases of one import (spec section 10, step 11f; 6.2 `student_aliases`;
 * 14.62). Pure: the import hands in every student and the alias file and writes the rows.
 *
 * 1. User rule aliases. A costume student "이름(옷)" whose name has two letters gets prefix+name
 *    (마키(캠핑) → 캠마키), three letters prefix+the last two (호시노(수영복) → 수시노). The prefixes
 *    are the costume's line of the prefix table, otherwise the costume's first letter. No rule
 *    alias for a name of one letter or four and more, or a costume or name of several words.
 * 2. SchaleDB `SearchTags`, except those equal to the student's own name ([searchText]).
 * 3. The alias file: a line with `enabled` adds a `file` alias (it replaces a rule or SchaleDB
 *    alias of the same text, which keeps it once), a line without turns that student's alias off.
 *    A line for an unknown student, an added alias equal to a student name, or turning off an
 *    alias the student does not have is skipped with an [ImportWarningType.ALIAS_SKIPPED].
 *
 * Aliases are compared as the search compares them ([searchText]). One alias belongs to one
 * student; the two forms of one student (the same `DevName` before a trailing `_01`/`_02`) share
 * it without a collision. Otherwise a `file` alias wins over rule and SchaleDB ones, and among
 * those the smallest student ID (released first) wins. The losers' aliases are not kept, and each
 * collided alias gets one [ImportWarningType.ALIAS_COLLISION] line: the alias, who has it and who
 * does not. Turned-off aliases take no part.
 */
object StudentAliases {
    /** As the screen's search compares (web `studentSearch.ts`): no spaces, brackets or "*". */
    fun searchText(text: String): String =
        Normalizer
            .normalize(text, Normalizer.Form.NFC)
            .replace(STRIPPED, "")
            .lowercase(Locale.ROOT)

    /** The user rule aliases of [name], with [prefixes] by costume (spec 14.62). */
    fun ruleAliases(
        name: String,
        prefixes: Map<String, List<String>>,
    ): List<String> {
        val match = COSTUME_NAME.matchEntire(name) ?: return emptyList()
        val (base, costume) = match.destructured
        if (base.any(Char::isWhitespace) || costume.any(Char::isWhitespace)) return emptyList()
        val letters = base.codePoints().toArray()
        val tail =
            when (letters.size) {
                2 -> base
                3 -> String(letters, 1, 2)
                else -> return emptyList()
            }
        val heads = prefixes[costume] ?: listOf(String(Character.toChars(costume.codePointAt(0))))
        return heads.map { it + tail }
    }

    /** Two forms of one student share this; null for a student without forms. */
    fun formGroup(devName: String?): String? = devName?.let { FORM_DEV_NAME.matchEntire(it)?.groupValues?.get(1) }

    fun build(
        students: List<AliasStudent>,
        file: StudentAliasFileContent,
    ): AliasBuild {
        val sorted = students.sortedBy { it.id }
        val byId = sorted.associateBy { it.id }
        val nameKeys = sorted.map { searchText(it.name) }.toSet()
        val prefixes = file.costumePrefixes.associate { it.costume to it.prefixes }
        val warnings = mutableListOf<AliasWarning>()

        // Each student's aliases by search text, in source order.
        val candidates = sorted.associate { it.id to linkedMapOf<String, StudentAlias>() }
        for (student in sorted) {
            val own = searchText(student.name)
            val map = candidates.getValue(student.id)
            ruleAliases(student.name, prefixes).forEach { alias ->
                map.putIfAbsent(searchText(alias), StudentAlias(student.id, alias, AliasSource.RULE, true))
            }
            student.searchTags.forEach { tag ->
                val key = searchText(tag)
                if (key.isNotEmpty() && key != own && tag.length <= StudentAliasFile.MAX_ALIAS) {
                    map.putIfAbsent(key, StudentAlias(student.id, tag, AliasSource.SCHALEDB, true))
                }
            }
        }

        for (line in file.aliases) {
            val student = byId[line.studentId]
            if (student == null) {
                warnings += skipped(line, "학생 ${line.studentId}이(가) 없습니다")
                continue
            }
            val key = searchText(line.alias)
            val map = candidates.getValue(student.id)
            if (line.enabled) {
                if (key in nameKeys) {
                    warnings += skipped(line, "학생 이름과 같습니다")
                    continue
                }
                map[key] = StudentAlias(student.id, line.alias, AliasSource.FILE, true)
            } else {
                val existing = map[key]
                if (existing == null) {
                    warnings += skipped(line, "${label(student)}에게 끌 별칭이 없습니다")
                    continue
                }
                map[key] = existing.copy(enabled = false)
            }
        }

        warnings += resolveCollisions(sorted, candidates)
        return AliasBuild(candidates.values.flatMap { it.values }, warnings)
    }

    /** Leaves each enabled alias with one student (two forms of one count as one). */
    private fun resolveCollisions(
        sorted: List<AliasStudent>,
        candidates: Map<Int, MutableMap<String, StudentAlias>>,
    ): List<AliasWarning> {
        val holders = linkedMapOf<String, MutableList<Pair<AliasStudent, StudentAlias>>>()
        for (student in sorted) {
            candidates.getValue(student.id).forEach { (key, alias) ->
                if (alias.enabled) holders.getOrPut(key) { mutableListOf() } += student to alias
            }
        }
        val warnings = mutableListOf<AliasWarning>()
        for ((key, list) in holders) {
            // In ID order, so the first unit is the one released first.
            val units = list.groupBy { (student, _) -> formGroup(student.devName) ?: "#${student.id}" }
            if (units.size < 2) continue
            val fileUnits = units.filterValues { members -> members.any { it.second.source == AliasSource.FILE } }
            val ownerKey = (fileUnits.keys.firstOrNull() ?: units.keys.first())
            val owner = units.getValue(ownerKey)
            val losers = units.filterKeys { it != ownerKey }.values.flatten()
            losers.forEach { (student, _) -> candidates.getValue(student.id).remove(key) }
            val alias = owner.first().second.alias
            val why = if (fileUnits.isNotEmpty()) " (별칭 파일이 이김)" else ""
            warnings +=
                AliasWarning(
                    ImportWarningType.ALIAS_COLLISION,
                    owner.first().first.id,
                    "별칭 겹침 \"$alias\": 가진 학생 ${owner.joinToString { (s, a) -> "${label(s)} ${a.source.code}" }}; " +
                        "못 가진 학생 ${losers.joinToString { (s, a) -> "${label(s)} ${a.source.code}" }}$why",
                )
        }
        return warnings
    }

    private fun skipped(
        line: FileAlias,
        why: String,
    ) = AliasWarning(
        ImportWarningType.ALIAS_SKIPPED,
        line.studentId,
        "별칭 파일 줄 건너뜀 (학생 ${line.studentId}, \"${line.alias}\"${if (line.enabled) "" else ", 끄기"}): $why",
    )

    private fun label(student: AliasStudent) = "${student.id} ${student.name}"

    private val STRIPPED = Regex("[\\s()（）*]")
    private val COSTUME_NAME = Regex("^(.+)\\((.+)\\)$")
    private val FORM_DEV_NAME = Regex("^(.+)_0[12]$")
}
