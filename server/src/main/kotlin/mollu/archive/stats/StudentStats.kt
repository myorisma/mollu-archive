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
    /**
     * The public tactics with these five filters, with or without the student: equal to
     * `GET /tactics` `totalCount` for them, no `include` (Step 12 plan A6.4).
     */
    val publicTacticCount: Int,
)

/** `GET /stats/students/{id}/partners`: who shares the student's public tactics (Step 12 plan A6.3). */
data class StudentPartnersResponse(
    val studentId: Int,
    /** Equal to `GET /tactics?include={id}` `totalCount`. */
    val tacticCount: Int,
    /**
     * At most [StudentStatsService.PARTNER_LIMIT]: most shared tactics first, then the newest
     * shared one, then id.
     */
    val partners: List<StudentPartner>,
)

data class StudentPartner(
    val studentId: Int,
    /** Equal to `GET /tactics?include={id}&include={studentId}` `totalCount`. */
    val tacticCount: Int,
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
        val grouped =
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
                )
        val rowKey = DSL.row(TACTICS.BOSS_KEY, TACTICS.CONTENT, TACTICS.TERRAIN, TACTICS.ARMOR_TYPE, TACTICS.DIFFICULTY)
        // The five filters of a row, as stored.
        val keyOf = { r: Record -> rowKey.fields().map { r.get(it) } }
        // Each row's public tactics with or without the student, for the rows present only.
        val publicCount = DSL.count()
        val publicCounts =
            if (grouped.isEmpty()) {
                emptyMap()
            } else {
                dsl
                    .select(
                        TACTICS.BOSS_KEY,
                        TACTICS.CONTENT,
                        TACTICS.TERRAIN,
                        TACTICS.ARMOR_TYPE,
                        TACTICS.DIFFICULTY,
                        publicCount,
                    ).from(TACTICS)
                    .where(
                        TacticRules.listed,
                        rowKey.`in`(
                            grouped.map {
                                DSL.row(
                                    it.get(TACTICS.BOSS_KEY),
                                    it.get(TACTICS.CONTENT),
                                    it.get(TACTICS.TERRAIN),
                                    it.get(TACTICS.ARMOR_TYPE),
                                    it.get(TACTICS.DIFFICULTY),
                                )
                            },
                        ),
                    ).groupBy(
                        TACTICS.BOSS_KEY,
                        TACTICS.CONTENT,
                        TACTICS.TERRAIN,
                        TACTICS.ARMOR_TYPE,
                        TACTICS.DIFFICULTY,
                    ).fetch()
                    .associate { keyOf(it) to it.get(publicCount) }
            }
        val rows =
            grouped.map {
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
                    publicTacticCount = publicCounts.getValue(keyOf(it)),
                )
            }
        return StudentStatsResponse(
            studentId = studentId,
            tacticCount = rows.sumOf { it.tacticCount },
            assistOnlyCount = rows.sumOf { it.assistOnlyCount },
            rows = rows,
        )
    }

    /**
     * Every other student in any slot of the same tactics, the 조력자 included; a tactic counts once
     * per partner however many slots hold it. The student's own count is the list's `include`.
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun partnersOf(studentId: Int): StudentPartnersResponse {
        if (!dsl.fetchExists(STUDENTS, STUDENTS.ID.eq(studentId))) throw StudentNotFoundException()
        val has = TacticListService.hasMember(StudentCondition(studentId, null), DSL.noCondition(), GradeMatch.AT_MOST)
        val tacticCount = dsl.fetchCount(TACTICS, TacticRules.listed.and(has))
        val m = TACTIC_PARTY_MEMBERS
        val shared = DSL.countDistinct(m.TACTIC_ID)
        val partners =
            dsl
                .select(m.STUDENT_ID, shared)
                .from(TACTICS)
                .join(m)
                .on(m.TACTIC_ID.eq(TACTICS.ID))
                .where(TacticRules.listed, has, m.STUDENT_ID.ne(studentId))
                .groupBy(m.STUDENT_ID)
                .orderBy(shared.desc(), DSL.max(TACTICS.PUBLISHED_AT).desc(), m.STUDENT_ID)
                .limit(PARTNER_LIMIT)
                .fetch { StudentPartner(it.get(m.STUDENT_ID)!!, it.get(shared)) }
        return StudentPartnersResponse(studentId, tacticCount, partners)
    }

    companion object {
        const val PARTNER_LIMIT = 8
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

    @GetMapping("/{id}/partners")
    @ApiResponse(
        responseCode = "200",
        description = "The students most often in the same public tactics; none when there is no tactic.",
        content = [MediaContent(schema = Schema(implementation = StudentPartnersResponse::class))],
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
    fun studentPartners(
        @PathVariable id: Int,
    ): StudentPartnersResponse = service.partnersOf(id)
}
