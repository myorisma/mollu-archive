package mollu.archive.basedata

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The alias rules of spec 14.62 and step 11f ([StudentAliases]), without a database. */
class StudentAliasesTest {
    private val table =
        mapOf(
            "무장" to listOf("무", "임"),
            "새해" to listOf("새", "뉴", "정"),
            "체육복" to listOf("체", "운"),
        )

    private fun file(vararg aliases: FileAlias) =
        StudentAliasFileContent(table.map { (costume, prefixes) -> CostumePrefix(costume, prefixes) }, aliases.toList())

    private fun AliasBuild.of(id: Int) = rows.filter { it.studentId == id }

    private fun AliasBuild.enabledOf(id: Int) = of(id).filter { it.enabled }.map { it.alias }.toSet()

    @Test
    fun `the user rule - two letters take the whole name, three the last two`() {
        assertEquals(listOf("캠마키"), StudentAliases.ruleAliases("마키(캠핑)", table))
        assertEquals(listOf("바카린"), StudentAliases.ruleAliases("카린(바니걸)", table))
        assertEquals(listOf("수시노"), StudentAliases.ruleAliases("호시노(수영복)", table))
        assertEquals(listOf("수로코"), StudentAliases.ruleAliases("시로코(수영복)", table))
    }

    @Test
    fun `the prefix table gives several first letters`() {
        assertEquals(listOf("무시노", "임시노"), StudentAliases.ruleAliases("호시노(무장)", table))
        assertEquals(listOf("새요코", "뉴요코", "정요코"), StudentAliases.ruleAliases("카요코(새해)", table))
        assertEquals(listOf("체마리", "운마리"), StudentAliases.ruleAliases("마리(체육복)", table))
        assertEquals(listOf("체우카", "운우카"), StudentAliases.ruleAliases("유우카(체육복)", table))
    }

    @Test
    fun `no rule alias for one letter, four and more, several words or no costume`() {
        assertEquals(emptyList(), StudentAliases.ruleAliases("슌(수영복)", table))
        assertEquals(emptyList(), StudentAliases.ruleAliases("사쿠라코(아이돌)", table))
        assertEquals(emptyList(), StudentAliases.ruleAliases("가나(두 단어)", table))
        assertEquals(emptyList(), StudentAliases.ruleAliases("쇼쿠호 미사키", table))
        assertEquals(emptyList(), StudentAliases.ruleAliases("호시노", table))
        assertEquals(emptyList(), StudentAliases.ruleAliases("시로코*테러", table))
    }

    @Test
    fun `two forms are told by the DevName before _01 or _02`() {
        assertEquals("CH0258", StudentAliases.formGroup("CH0258_01"))
        assertEquals("CH0258", StudentAliases.formGroup("CH0258_02"))
        assertNull(StudentAliases.formGroup("CH0091"))
        assertNull(StudentAliases.formGroup(null))
    }

    @Test
    fun `rule, then SchaleDB tags - one row per text, the student's own name left out`() {
        val build =
            StudentAliases.build(
                listOf(
                    AliasStudent(1, "호시노(수영복)", "CH1", listOf("수시노", "호시노 수영복", "수 시노", "물시노")),
                    AliasStudent(2, "시로코*테러", "CH2", listOf("시로코 테러", "테러코")),
                ),
                file(),
            )

        assertEquals(
            listOf(
                StudentAlias(1, "수시노", AliasSource.RULE, true),
                StudentAlias(1, "물시노", AliasSource.SCHALEDB, true),
                StudentAlias(2, "테러코", AliasSource.SCHALEDB, true),
            ),
            build.rows,
        )
        assertEquals(emptyList(), build.warnings)
    }

    @Test
    fun `the first released student keeps a collided alias and each alias gets one warning line`() {
        val build =
            StudentAliases.build(
                listOf(
                    AliasStudent(20049, "미사키(수영복)", "CH3", listOf("수사키")),
                    AliasStudent(10145, "키사키(수영복)", "CH2"),
                    AliasStudent(10072, "사키(수영복)", "CH1"),
                ),
                file(),
            )

        assertEquals(setOf("수사키"), build.enabledOf(10072))
        assertEquals(emptyList(), build.of(10145))
        assertEquals(emptyList(), build.of(20049))
        assertEquals(
            listOf(
                AliasWarning(
                    ImportWarningType.ALIAS_COLLISION,
                    10072,
                    "별칭 겹침 \"수사키\": 가진 학생 10072 사키(수영복) rule; " +
                        "못 가진 학생 10145 키사키(수영복) rule, 20049 미사키(수영복) rule",
                ),
            ),
            build.warnings,
        )
    }

    @Test
    fun `the file adds an exception and turns the collided alias off, leaving no warning`() {
        val build =
            StudentAliases.build(
                listOf(
                    AliasStudent(10072, "사키(수영복)", "CH1", listOf("수사키")),
                    AliasStudent(10145, "키사키(수영복)", "CH2", listOf("수키키", "수사키")),
                ),
                file(FileAlias(10145, "수키키", true), FileAlias(10145, "수사키", false)),
            )

        assertEquals(setOf("수사키"), build.enabledOf(10072))
        assertEquals(
            listOf(
                StudentAlias(10145, "수사키", AliasSource.RULE, false),
                StudentAlias(10145, "수키키", AliasSource.FILE, true),
            ),
            build.of(10145),
        )
        assertEquals(emptyList(), build.warnings)
    }

    @Test
    fun `a file alias wins over another student's rule or SchaleDB alias, with a warning`() {
        val build =
            StudentAliases.build(
                listOf(
                    AliasStudent(1, "나나(캠핑)", "CH1"),
                    AliasStudent(2, "다라(캠핑)", "CH2", listOf("캠나나")),
                    AliasStudent(3, "마바(수영복)", "CH3"),
                ),
                file(FileAlias(3, "캠나나", true)),
            )

        assertEquals(setOf("수마바", "캠나나"), build.enabledOf(3))
        assertEquals(emptySet(), build.enabledOf(1))
        assertEquals(setOf("캠다라"), build.enabledOf(2))
        assertEquals(
            listOf(
                "별칭 겹침 \"캠나나\": 가진 학생 3 마바(수영복) file; " +
                    "못 가진 학생 1 나나(캠핑) rule, 2 다라(캠핑) schaledb (별칭 파일이 이김)",
            ),
            build.warnings.map { it.message },
        )
    }

    @Test
    fun `two forms of one student share aliases without a warning and keep their own`() {
        val build =
            StudentAliases.build(
                listOf(
                    AliasStudent(10098, "호시노(무장)", "CH0258_02", listOf("무시노", "임시노", "방시노")),
                    AliasStudent(10099, "호시노(무장)", "CH0258_01", listOf("무시노", "임시노", "공시노")),
                    AliasStudent(10143, "슌(수영복)", "CH0355_01", listOf("수슌")),
                    AliasStudent(10144, "슈에링(수영복)", "CH0355_02", listOf("수슌", "수슈에링")),
                ),
                file(),
            )

        assertEquals(setOf("무시노", "임시노", "방시노"), build.enabledOf(10098))
        assertEquals(setOf("무시노", "임시노", "공시노"), build.enabledOf(10099))
        assertEquals(setOf("수슌"), build.enabledOf(10143))
        // The rule gives 슈에링 "수에링" too; the form's own aliases are not shared.
        assertEquals(setOf("수에링", "수슌", "수슈에링"), build.enabledOf(10144))
        assertEquals(emptyList(), build.warnings)
    }

    @Test
    fun `a file line for an unknown student, a student name or nothing to turn off is skipped with a warning`() {
        val build =
            StudentAliases.build(
                listOf(AliasStudent(1, "나나(캠핑)"), AliasStudent(2, "호시노")),
                file(
                    FileAlias(9, "없음", true),
                    FileAlias(1, "호 시노", true),
                    FileAlias(1, "없는별칭", false),
                ),
            )

        assertEquals(listOf(StudentAlias(1, "캠나나", AliasSource.RULE, true)), build.rows)
        assertEquals(
            listOf(
                AliasWarning(ImportWarningType.ALIAS_SKIPPED, 9, "별칭 파일 줄 건너뜀 (학생 9, \"없음\"): 학생 9이(가) 없습니다"),
                AliasWarning(
                    ImportWarningType.ALIAS_SKIPPED,
                    1,
                    "별칭 파일 줄 건너뜀 (학생 1, \"호 시노\"): 학생 이름과 같습니다",
                ),
                AliasWarning(
                    ImportWarningType.ALIAS_SKIPPED,
                    1,
                    "별칭 파일 줄 건너뜀 (학생 1, \"없는별칭\", 끄기): 1 나나(캠핑)에게 끌 별칭이 없습니다",
                ),
            ),
            build.warnings,
        )
    }

    @Test
    fun `turning off works on a SchaleDB alias too, and a turned-off alias takes no part in collisions`() {
        val build =
            StudentAliases.build(
                listOf(
                    AliasStudent(1, "가나(수영복)", "CH1", listOf("수다")),
                    AliasStudent(2, "다라(수영복)", "CH2", listOf("수다")),
                ),
                file(FileAlias(1, "수다", false)),
            )

        assertEquals(setOf("수다", "수다라"), build.enabledOf(2))
        assertTrue(StudentAlias(1, "수다", AliasSource.SCHALEDB, false) in build.rows)
        assertEquals(emptyList(), build.warnings)
    }
}
