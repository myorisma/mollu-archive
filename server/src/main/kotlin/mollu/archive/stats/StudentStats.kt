package mollu.archive.stats

import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.Content
import mollu.archive.basedata.Difficulty
import mollu.archive.basedata.Terrain
import mollu.archive.jooq.tables.references.BOSSES
import mollu.archive.jooq.tables.references.STUDENTS
import mollu.archive.jooq.tables.references.TACTICS
import mollu.archive.jooq.tables.references.TACTIC_PARTY_MEMBERS
import mollu.archive.tactic.GradeMatch
import mollu.archive.tactic.StudentCondition
import mollu.archive.tactic.TacticListService
import mollu.archive.tactic.TacticRules
import mollu.archive.tactic.tacticCode
import org.jooq.DSLContext
import org.jooq.Record
import org.jooq.impl.DSL
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.ErrorResponseException
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.Instant
import io.swagger.v3.oas.annotations.media.Content as MediaContent

/**
 * `GET /stats/students/{id}`: the reverse lookup by student (spec 6.4, 8; Step 12 plan 3.2).
 * [tacticCount] and [assistOnlyCount] are the sums of the rows.
 */
data class StudentStatsResponse(
    val studentId: Int,
    /** Equal to `GET /tactics?include={id}` `totalCount`. */
    val tacticCount: Int,
    val assistOnlyCount: Int,
    /** Newest first (by [StudentStatsRow.latestAt]). */
    val rows: List<StudentStatsRow>,
)

/** One boss condition: the list's five column filters. */
data class StudentStatsRow(
    val bossKey: String,
    val content: Content,
    val terrain: Terrain,
    val armorType: ArmorType,
    val difficulty: Difficulty,
    /** Equal to `GET /tactics` `totalCount` for these five filters plus `include={id}`. */
    val tacticCount: Int,
    /** Of [tacticCount], the tactics where every slot holding the student is the 조력자. */
    val assistOnlyCount: Int,
    /** The newest `publishedAt` among the row's tactics. */
    val latestAt: Instant,
)

/** Written by Spring MVC's problem+json handling, as the inquiry errors. */
class StudentNotFoundException :
    ErrorResponseException(
        HttpStatus.NOT_FOUND,
        ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "There is no such student.").apply {
            setProperty("code", "studentNotFound")
        },
        null,
    )

/**
 * Counted per request on the public list's tactics ([TacticRules.listed]) that hold the student in
 * any slot, as the list's `include` ([TacticListService.hasMember]). `exists`, not a join, so a
 * tactic counts once however many parties hold the student.
 */
@Service
class StudentStatsService(
    private val dsl: DSLContext,
) {
    /** The student check and the counts in one snapshot. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun of(studentId: Int): StudentStatsResponse {
        if (!dsl.fetchExists(STUDENTS, STUDENTS.ID.eq(studentId))) throw StudentNotFoundException()
        val student = StudentCondition(studentId, null)
        val has = TacticListService.hasMember(student, DSL.noCondition(), GradeMatch.AT_MOST)
        val inParty = TacticListService.hasMember(student, TACTIC_PARTY_MEMBERS.ASSIST.isFalse, GradeMatch.AT_MOST)
        val tacticCount = DSL.count()
        val assistOnly = DSL.count().filterWhere(DSL.not(inParty))
        val latestAt = DSL.max(TACTICS.PUBLISHED_AT)
        val rows =
            dsl
                .select(
                    TACTICS.BOSS_KEY,
                    TACTICS.CONTENT,
                    TACTICS.TERRAIN,
                    TACTICS.ARMOR_TYPE,
                    TACTICS.DIFFICULTY,
                    BOSSES.EXTERNAL_ID,
                    tacticCount,
                    assistOnly,
                    latestAt,
                ).from(TACTICS)
                .join(BOSSES)
                .on(BOSSES.KEY.eq(TACTICS.BOSS_KEY))
                .where(TacticRules.listed, has)
                .groupBy(
                    TACTICS.BOSS_KEY,
                    TACTICS.CONTENT,
                    TACTICS.TERRAIN,
                    TACTICS.ARMOR_TYPE,
                    TACTICS.DIFFICULTY,
                    BOSSES.EXTERNAL_ID,
                ).fetch()
                // Newest first, then the boss order of `GET /bosses`, content and difficulty.
                .sortedWith(
                    compareByDescending<Record> { it.get(latestAt) }
                        .thenBy(nullsLast()) { it.get(BOSSES.EXTERNAL_ID) }
                        .thenBy { it.get(TACTICS.BOSS_KEY) }
                        .thenBy { tacticCode(it.get(TACTICS.CONTENT)) { c -> Content.fromCode(c) } }
                        .thenBy { tacticCode(it.get(TACTICS.DIFFICULTY)) { c -> Difficulty.fromCode(c) } },
                ).map {
                    StudentStatsRow(
                        bossKey = it.get(TACTICS.BOSS_KEY)!!,
                        content = tacticCode(it.get(TACTICS.CONTENT)) { c -> Content.fromCode(c) },
                        terrain = tacticCode(it.get(TACTICS.TERRAIN)) { c -> Terrain.fromCode(c) },
                        armorType = tacticCode(it.get(TACTICS.ARMOR_TYPE)) { c -> ArmorType.fromCode(c) },
                        difficulty = tacticCode(it.get(TACTICS.DIFFICULTY)) { c -> Difficulty.fromCode(c) },
                        tacticCount = it.get(tacticCount),
                        assistOnlyCount = it.get(assistOnly),
                        // tactics_published_check: a public tactic has one.
                        latestAt = it.get(latestAt)!!.toInstant(),
                    )
                }
        return StudentStatsResponse(
            studentId = studentId,
            tacticCount = rows.sumOf { it.tacticCount },
            assistOnlyCount = rows.sumOf { it.assistOnlyCount },
            rows = rows,
        )
    }
}

/** Anyone (SecurityConfig). `Cache-Control: no-store` comes from Spring Security, as for the list. */
@RestController
@RequestMapping("/api/v1/stats/students")
class StudentStatsController(
    private val service: StudentStatsService,
) {
    @GetMapping("/{id}")
    @ApiResponse(
        responseCode = "200",
        description = "The student's public tactics counted by boss condition; no rows when there is none.",
        content = [MediaContent(schema = Schema(implementation = StudentStatsResponse::class))],
    )
    @ApiResponse(
        responseCode = "404",
        description = "`code`: `studentNotFound`.",
        content = [
            MediaContent(
                mediaType = MediaType.APPLICATION_PROBLEM_JSON_VALUE,
                schema = Schema(implementation = ProblemDetail::class),
            ),
        ],
    )
    fun studentStats(
        @PathVariable id: Int,
    ): StudentStatsResponse = service.of(id)
}
