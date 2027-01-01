package mollu.archive.basedata.schaledb

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Region
import mollu.archive.basedata.Terrain
import mollu.archive.schedule.DungeonType
import mollu.archive.schedule.EventRunType
import mollu.archive.schedule.MultiFloorRaidDetails
import mollu.archive.schedule.TimeAttackDetails
import org.junit.jupiter.api.Test
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The future schedule's part of the made-up SchaleDB files (plan 2026-11-29-future-schedule). */
class SchaleDbScheduleParserTest {
    private val parser = SchaleDbParser("https://schaledb.test")

    private fun parse(files: SchaleDbFiles = SchaleDbFixtures.files()) = parser.parse(files).schedule

    private fun config(change: (String) -> String) =
        SchaleDbFixtures.files().copy(config = change(String(SchaleDbFixtures.read("config.min.json"))).toByteArray())

    @Test
    fun `the fixtures give the event runs, the names, the pickups and the open raids`() {
        val schedule = parse()

        assertEquals(emptyList(), schedule.problems)
        val events = assertNotNull(schedule.events)
        // Event 903 has only a China run, which is not ours.
        assertEquals(
            listOf("901/first", "901/rerun", "902/first", "902/permanent"),
            events.items.map { it.key().toString() },
        )
        assertEquals(emptyMap(), events.failedKeys)
        val original = events.items.first()
        assertEquals(Period(Instant.ofEpochSecond(1700000000), Instant.ofEpochSecond(1701000000)), original.jp)
        assertEquals(Period(Instant.ofEpochSecond(1709000000), Instant.ofEpochSecond(1710000000)), original.global)
        assertNull(events.items[1].global, "the rerun has not reached the global service")
        assertEquals(EventRunType.PERMANENT, events.items[3].runType)

        val names = assertNotNull(schedule.eventNames)
        assertEquals("테스트이벤트하나", names.names[901])
        assertEquals(emptySet(), names.unreadable)

        assertEquals(
            listOf(Region.JP to listOf(91018, 91001), Region.GLOBAL to listOf(91002, 91003)),
            schedule.pickups.map { it.region to it.studentIds },
        )
        // WorldRaid is not recorded.
        assertEquals(
            listOf(
                SchaleDbOpenRaid(
                    Region.JP,
                    1000002,
                    Period(Instant.ofEpochSecond(1800000000), Instant.ofEpochSecond(1802000000)),
                    MultiFloorRaidDetails(
                        1000002,
                        Terrain.OUTDOOR,
                        listOf(ArmorType.HEAVY),
                        "테스트층보스브라보",
                        "fake",
                        BossAttackType.EXPLOSION,
                    ),
                ),
                SchaleDbOpenRaid(
                    Region.GLOBAL,
                    1,
                    Period(Instant.ofEpochSecond(1799000000), Instant.ofEpochSecond(1799500000)),
                    TimeAttackDetails(
                        1,
                        DungeonType.SHOOTING,
                        Terrain.OUTDOOR,
                        listOf(ArmorType.LIGHT),
                        BossAttackType.NORMAL,
                    ),
                ),
                SchaleDbOpenRaid(
                    Region.GLOBAL,
                    1000001,
                    Period(Instant.ofEpochSecond(1798000000), Instant.ofEpochSecond(1800000000)),
                    MultiFloorRaidDetails(
                        1000001,
                        Terrain.STREET,
                        listOf(ArmorType.LIGHT),
                        "테스트층보스알파",
                        "fake",
                        BossAttackType.EXPLOSION,
                    ),
                ),
            ),
            schedule.openRaids,
        )
    }

    @Test
    fun `an events file that cannot be had or read is a problem, not a file error`() {
        for (events in listOf(
            OptionalFile.Unavailable("GET x answered HTTP 404, expected 200"),
            SchaleDbFixtures.text("not json"),
            SchaleDbFixtures.text("""{"Events": {}}"""),
            SchaleDbFixtures.text("""{"Events": []}"""),
            SchaleDbFixtures.text("""{"Events": [{"Id": 1, "Original": {"EventOpenJp": 2, "EventCloseJp": 1}}]}"""),
        )) {
            val schedule = parse(SchaleDbFixtures.files(events = events))

            assertNull(schedule.events)
            assertEquals(listOf("events"), schedule.problems.map { it.source })
            // The rest is read as usual.
            assertEquals(2, schedule.pickups.size)
            assertNotNull(schedule.eventNames)
        }
    }

    @Test
    fun `a bad event run fails alone`() {
        val events =
            SchaleDbFixtures.text(
                """
                {"Events": [
                  {"Id": 1, "Original": {"EventOpenJp": 10, "EventCloseJp": 20}, "Rerun": {"EventOpenJp": 30}},
                  {"Id": 2, "Original": {"EventOpenJp": 10, "EventCloseJp": "20"}, "Permanent": []},
                  {"Id": 3, "Original": {"EventOpenGlobal": 10, "EventCloseGlobal": 20}},
                  {"Id": 3, "Original": {"EventOpenGlobal": 10, "EventCloseGlobal": 20}},
                  {"Original": {}}
                ]}
                """.trimIndent(),
            )

        val result = assertNotNull(parse(SchaleDbFixtures.files(events = events)).events)

        assertEquals(listOf("1/first"), result.items.map { it.key().toString() })
        assertEquals(
            mapOf(
                "1/rerun" to "Rerun has only one of EventOpenJp and EventCloseJp",
                "2/first" to "Original.EventCloseJp is not a whole number",
                "2/permanent" to "Permanent is not an object",
                "3/first" to "duplicate Id",
            ),
            result.failedKeys.mapKeys { it.key.toString() },
        )
        assertEquals(1, result.unkeyedFailures.size)
    }

    @Test
    fun `names that cannot be read are a problem, and a bad single name is only marked`() {
        val missing = parse(SchaleDbFixtures.files(localization = SchaleDbFixtures.text("""{"UI": {}}""")))
        assertNull(missing.eventNames)
        assertEquals(listOf("eventNames"), missing.problems.map { it.source })

        val names =
            parse(
                SchaleDbFixtures.files(
                    localization =
                        SchaleDbFixtures.text(
                            """{"EventName": {"901": "", "902": 5, "903": "이름", "x": "y"}}""",
                        ),
                ),
            ).eventNames
        assertEquals(mapOf(903 to "이름"), assertNotNull(names).names)
        assertEquals(setOf(901, 902), names.unreadable)
    }

    @Test
    fun `current pickups that are missing, empty or unreadable are problems`() {
        val missing =
            parse(
                config {
                    it.replace(
                        """"CurrentGacha": [{"characters": [91018, 91001], "start": 1800000000, "end": 1801000000}],""",
                        "",
                    )
                },
            )
        assertEquals(listOf("pickup/jp"), missing.problems.map { it.source })
        assertEquals(listOf(Region.GLOBAL), missing.pickups.map { it.region })

        val empty =
            parse(
                config {
                    it.replace(
                        """[{"characters": [91002, 91003], "start": 1799000000, "end": 1800000000}]""",
                        "[]",
                    )
                },
            )
        assertEquals(listOf("pickup/global"), empty.problems.map { it.source })
        assertTrue("no pickup is open" in empty.problems.single().message)

        val unreadable = parse(config { it.replace(""""characters": [91002, 91003]""", """"characters": ["91002"]""") })
        assertEquals(listOf("pickup/global"), unreadable.problems.map { it.source })
    }

    @Test
    fun `current raids that cannot be read are problems, and no open raid is not one`() {
        val notAList =
            parse(
                config {
                    it.replace(
                        Regex(""""CurrentRaid": \[(\s*\{"type": "TimeAttack)"""),
                        """"CurrentRaid": {}, "Old": [$1""",
                    )
                },
            )
        assertEquals(listOf("time_attack/global", "multi_floor_raid/global"), notAList.problems.map { it.source })

        val unknownTimeAttack =
            parse(
                config { it.replace(""""type": "TimeAttack", "raid": 1,""", """"type": "TimeAttack", "raid": 99,""") },
            )
        assertEquals(listOf("time_attack/global"), unknownTimeAttack.problems.map { it.source })
        assertTrue("no TimeAttack with Id 99" in unknownTimeAttack.problems.single().message)

        val noLists = parse(SchaleDbFixtures.files().copy(raids = withoutRaidLists()))
        assertEquals(
            listOf(
                "multi_floor_raid/jp",
                "time_attack/global",
                "multi_floor_raid/global",
                "time_attack/jp_only",
                "time_attack/rules",
                "multi_floor_raid/sections",
            ),
            noLists.problems.map { it.source },
        )
        assertNull(noLists.jpOnlyTimeAttacks)
        assertNull(noLists.timeAttackRules, "no drill list: the stored rules are kept")

        val none = parse(config { it.replace(Regex(""""CurrentRaid": \[[^\]]*]"""), """"CurrentRaid": []""") })
        assertEquals(emptyList(), none.problems)
        assertEquals(emptyList(), none.openRaids)
    }

    @Test
    fun `a close on or after 2099-01-01 is no end`() {
        val events =
            SchaleDbFixtures.text(
                """{"Events": [
                | {"Id": 854, "Original": {"EventOpenJp": 1700000000, "EventCloseJp": 4102412400,
                |  "EventOpenGlobal": 1709000000, "EventCloseGlobal": 4102412400}},
                | {"Id": 855, "Original": {"EventOpenJp": 1700000000, "EventCloseJp": 4070908799}},
                | {"Id": 856, "Original": {"EventOpenJp": 1700000000, "EventCloseJp": 4070908800}}]}
                """.trimMargin(),
            )
        val files =
            config {
                it.replace(
                    """"start": 1799000000, "end": 1800000000}""",
                    """"start": 1799000000, "end": 4102412400}""",
                )
            }.copy(events = events)

        val schedule = parse(files)

        assertEquals(emptyList(), schedule.problems)
        val (conquest, before, threshold) = schedule.events!!.items
        assertEquals(Period(Instant.ofEpochSecond(1700000000), null), conquest.jp)
        assertEquals(Period(Instant.ofEpochSecond(1709000000), null), conquest.global)
        // 2098-12-31T23:59:59Z is still an end; 2099-01-01T00:00:00Z is not.
        assertEquals(Instant.parse("2098-12-31T23:59:59Z"), before.jp!!.endsAt)
        assertEquals(Instant.ofEpochSecond(4070908799), before.jp.endsAt)
        assertEquals(Period(Instant.ofEpochSecond(1700000000), null), threshold.jp)
        assertNull(
            schedule.pickups
                .single { it.region == Region.GLOBAL }
                .period.endsAt,
        )
    }

    @Test
    fun `the time attacks made public only in Japan are listed`() {
        // Id 1 is out in all three regions; Id 2 only in Japan.
        assertEquals(
            listOf(
                TimeAttackDetails(
                    2,
                    DungeonType.ESCORT,
                    Terrain.INDOOR,
                    listOf(ArmorType.HEAVY),
                    BossAttackType.NORMAL,
                ),
            ),
            parse().jpOnlyTimeAttacks,
        )

        val released =
            parse(
                raids {
                    it.replace(
                        """"Id": 2, "IsReleased": [true, false, false]""",
                        """"Id": 2, "IsReleased": [true, true, false]""",
                    )
                },
            )
        assertEquals(emptyList(), released.problems)
        assertEquals(emptyList(), released.jpOnlyTimeAttacks, "out on Global: not Japan-only")
    }

    /** Spec 6.2 v1.185: the highest difficulty's rules, without the terrain and armor rules. */
    @Test
    fun `a drill's rules are its highest difficulty's, without the terrain and armor rules`() {
        assertEquals(
            mapOf(
                1 to
                    listOf(
                        DrillRule("가짜 규칙 하나", "timeattackgeas_icon_fake_a"),
                        DrillRule("가짜 규칙 둘", "timeattackgeas_icon_fake_b"),
                    ),
                2 to emptyList(),
            ),
            parse().timeAttackRules,
        )

        // Rule IDs past the Int range, as SchaleDB's are (2570956929): read the same.
        val large =
            parse(
                raids {
                    it
                        .replace("""{"Id": 14}""", """{"Id": 2570956929}""")
                        .replace("""{"Id": 14, "Icon"""", """{"Id": 2570956929, "Icon"""")
                },
            )
        assertEquals(parse().timeAttackRules, large.timeAttackRules)
        assertEquals(emptySet(), large.timeAttackRulesUnread)

        // A rule the list does not have: that drill has no rules and is named as unread, the others are read.
        val unknown = parse(raids { it.replace("""{"Id": 14}]]""", """{"Id": 15}]]""") })
        assertEquals(mapOf(2 to emptyList<DrillRule>()), unknown.timeAttackRules)
        assertEquals(setOf(1), unknown.timeAttackRulesUnread)
        // The boss page's 단계 read the same rules, so that drill fails there too (V95).
        assertEquals(listOf("time_attack/rules", "time_attack/steps"), unknown.problems.map { it.source })

        // No drill list: nothing is known, so nothing is read (the stored rules are kept).
        val noDrills = parse(raids { it.replace(""""TimeAttack":""", """"Gone":""") })
        assertNull(noDrills.timeAttackRules)
        assertTrue("time_attack/rules" in noDrills.problems.map { it.source })

        // No rule list: none known, and the stored ones are kept.
        val gone = parse(raids { it.replace(""""TimeAttackRules"""", """"Gone"""") })
        assertNull(gone.timeAttackRules)
        assertEquals(listOf("time_attack/rules"), gone.problems.map { it.source })
    }

    @Test
    fun `one unreadable time attack makes the Japan-only list a problem, and the rest is read`() {
        val first = """"Id": 1, "IsReleased": [true, true, true], "DungeonType""""
        val second = """"Id": 2, "IsReleased": [true, false, false]"""
        val cases =
            listOf(
                Triple(
                    first,
                    """"Id": 1, "IsReleased": [true, "yes", true], "DungeonType"""",
                    "[0]: IsReleased[1] is not",
                ),
                Triple(
                    first,
                    """"Id": 1, "IsReleased": [true], "DungeonType"""",
                    "[0]: IsReleased[1] is not true or false",
                ),
                Triple(first, """"Id": 1, "Gone": [true, true, true], "DungeonType"""", "[0]: IsReleased is missing"),
                Triple(second, """"Id": 1, "IsReleased": [true, false, false]""", "[1]: Id 1 is given twice"),
            )
        for ((from, replacement, message) in cases) {
            val schedule = parse(raids { it.replace(from, replacement) })

            assertNull(schedule.jpOnlyTimeAttacks, replacement)
            // The boss page's 단계 read the same IsReleased and Id, so that list fails too (V95); with
            // both drills as Id 1 it has two lines, the repeat and then nothing read.
            val sources = schedule.problems.map { it.source }.distinct()
            assertEquals(listOf("time_attack/jp_only", "time_attack/steps"), sources, replacement)
            assertTrue(message in schedule.problems.first().message, schedule.problems.first().message)
            assertNotNull(schedule.events, "the events are still read")
            assertEquals(3, schedule.openRaids.size, "the open raids are still read")
        }

        val badFacts = parse(raids { it.replace(""""DungeonType": "Escort"""", """"DungeonType": "Racing"""") })
        assertNull(badFacts.jpOnlyTimeAttacks)
        assertTrue("TimeAttack 2: unknown DungeonType" in badFacts.problems.single().message)
    }

    @Test
    fun `a 제약해제결전 row without a PathName, or with a stem that is no key, has no boss key`() {
        val pathName = """"PathName": "fake_light", """
        val replacements =
            listOf(
                "",
                """"PathName": 7, """,
                """"PathName": "Fake_light", """,
                """"PathName": "_light", """,
                """"PathName": "${"a".repeat(33)}_light", """,
            )
        for (replacement in replacements) {
            val raid = parse(raids { it.replace(pathName, replacement) }).openRaids.single { it.sourceId == 1000001 }
            val details = raid.details as MultiFloorRaidDetails

            assertNull(details.bossKey, replacement)
            assertEquals("테스트층보스알파", details.bossName, "the row is still read")
        }
    }

    @Test
    fun `a 제약해제결전 row keeps its highest difficulty's attack type, and a bad list fails the row`() {
        // Without a BulletType: no attack type, the row is still read.
        val noBullets = """"BulletType": ["Normal", "Normal", "Explosion"], "Name": "테스트층보스브라보""""
        val stripped = parse(raids { it.replace(noBullets, """"Name": "테스트층보스브라보"""") })
        val bravo = stripped.openRaids.single { it.sourceId == 1000002 }.details as MultiFloorRaidDetails
        assertNull(bravo.attackType)

        // 1000001's list only.
        val list = """"LightArmor", "BulletType": ["Normal", "Normal", "Explosion"], """
        for (bad in listOf("[]", """["Normal", "Laser"]""", "\"Explosion\"", "[7]")) {
            val parsed = parse(raids { it.replace(list, """"LightArmor", "BulletType": $bad, """) })
            assertTrue(parsed.openRaids.none { it.sourceId == 1000001 }, bad)
            // The boss page's 구간 read the same list, so they fail too (V95).
            val sources = parsed.problems.map { it.source }
            assertEquals(listOf("multi_floor_raid/global", "multi_floor_raid/sections"), sources, bad)
            assertTrue("BulletType" in parsed.problems.first().message, bad)
        }
    }

    @Test
    fun `a drill with an unknown BulletType fails, and one without has no attack type`() {
        val known = """"BulletType": "Normal", "ArmorType": "LightArmor""""
        val unknown = parse(raids { it.replace(known, """"BulletType": "Laser", "ArmorType": "LightArmor"""") })
        assertEquals(listOf("time_attack/global"), unknown.problems.map { it.source })
        assertTrue("unknown BulletType" in unknown.problems.single().message)

        val missing = parse(raids { it.replace(known, """"ArmorType": "LightArmor"""") })
        assertNull((missing.openRaids.single { it.sourceId == 1 }.details as TimeAttackDetails).attackType)
    }

    private fun raids(change: (String) -> String): SchaleDbFiles {
        val text = String(SchaleDbFixtures.read("raids.min.json"))
        val changed = change(text)
        check(changed != text) { "the raids fixture changed" }
        return SchaleDbFixtures.files().copy(raids = changed.toByteArray())
    }

    /** The fixture raids without the TimeAttack and MultiFloorRaid lists. */
    private fun withoutRaidLists(): ByteArray {
        val raids =
            SchaleDbParser.mapper.readTree(
                SchaleDbFixtures.read("raids.min.json"),
            ) as tools.jackson.databind.node.ObjectNode
        raids.remove("TimeAttack")
        raids.remove("MultiFloorRaid")
        return SchaleDbParser.mapper.writeValueAsBytes(raids)
    }

    /** The fixtures with student 91018 marked as a welfare (배포) student, and [items] and [events] given. */
    private fun welfare(
        items: String,
        events: OptionalFile = SchaleDbFixtures.optional("events.min.json"),
    ): SchaleDbFiles {
        val files = SchaleDbFixtures.files()
        val text = String(files.students)
        val changed = text.replace(""""Id": 91018,""", """"Id": 91018, "IsLimited": [2, 2, 2],""")
        check(changed != text)
        return files.copy(students = changed.toByteArray(), events = events, items = SchaleDbFixtures.text(items))
    }

    @Test
    fun `an items file without any event currency is a problem, and the stored welfare events are kept`() {
        val schedule = parse(welfare("""{"80003": {"Id": 80003, "Category": "Material", "Name": "가짜 재료"}}"""))

        assertNull(schedule.welfareEvents)
        // This items file has no gift either: the student detail's problem (SchaleDbDetailParserTest).
        assertEquals(
            listOf("welfare_student", "event_currency"),
            schedule.problems.map { it.source } - SchaleDbDetailParser.GIFTS,
        )
    }

    @Test
    fun `two events opening together in Japan give the smaller event ID`() {
        val events =
            SchaleDbFixtures.text(
                """{"Events": [{"Id": 905, "Original": {"EventOpenJp": 1700000000, "EventCloseJp": 1701000000}}, """ +
                    """{"Id": 904, "Original": {"EventOpenJp": 1700000000, "EventCloseJp": 1701000000}}]}""",
            )
        val items =
            """{"1": {"Id": 1, "EventId": 905, "EventBonus": {"Jp": [[91018, 2000]]}}, """ +
                """"2": {"Id": 2, "EventId": 904, "EventBonus": {"Jp": [[91018, 1000]]}}}"""

        val schedule = parse(welfare(items, events))

        assertEquals(mapOf(91018 to 904), schedule.welfareEvents)
    }

    @Test
    fun `a student listed only by events without a known first run in Japan has no event`() {
        // Event 903 has only a China run.
        val schedule = parse(welfare("""{"1": {"Id": 1, "EventId": 903, "EventBonus": {"Jp": [[91018, 2000]]}}}"""))

        assertEquals(emptyMap(), schedule.welfareEvents)
        // This items file has no names: the gifts and the reward names give their own lines.
        val others = setOf(SchaleDbDetailParser.GIFTS, SchaleDbRewardParser.REWARDS)
        assertEquals(emptyList(), schedule.problems.filter { it.source !in others })
    }

    private fun currencies(items: String) =
        parse(SchaleDbFixtures.files().copy(items = SchaleDbFixtures.text(items))).eventCurrencies

    @Test
    fun `the fixture's event currencies give both regions of EventBonus and the name`() {
        val currencies = assertNotNull(parse().eventCurrencies)

        assertEquals(
            listOf(
                SchaleDbEventCurrency(
                    80001,
                    901,
                    "가짜 재화 하나",
                    listOf(
                        EventBonus(EventRunType.FIRST, Region.GLOBAL, 91001, 1500),
                        EventBonus(EventRunType.FIRST, Region.JP, 91018, 2000),
                        EventBonus(EventRunType.FIRST, Region.JP, 91001, 1500),
                    ),
                ),
                SchaleDbEventCurrency(
                    80002,
                    902,
                    "가짜 재화 둘",
                    listOf(
                        EventBonus(EventRunType.FIRST, Region.JP, 91018, 1000),
                        EventBonus(EventRunType.FIRST, Region.JP, 91017, 2000),
                    ),
                ),
            ),
            currencies,
        )
    }

    @Test
    fun `EventBonusRerun Jp is the rerun list, and bad items and pairs give nothing`() {
        val currencies =
            currencies(
                """{"9": {"Id": 9, "Name": "가짜 재화 셋", "EventId": 905, "EventBonus": {"Jp": [[91018, 2000]]}, """ +
                    """"EventBonusRerun": {"Jp": [[91017, 1500], [91017, 900], ["x", 1], [91001, 0]]}}, """ +
                    // No EventId, a text EventId, an empty EventBonus, a rerun list alone: not currencies.
                    """"10": {"Id": 10, "EventBonus": {"Jp": [[91018, 2000]]}}, """ +
                    """"11": {"Id": 11, "EventId": "905", "EventBonus": {"Jp": [[91018, 2000]]}}, """ +
                    """"12": {"Id": 12, "EventId": 905, "EventBonus": {"Jp": []}}, """ +
                    """"13": {"Id": 13, "EventId": 905, "EventBonusRerun": {"Jp": [[91018, 2000]]}}, """ +
                    // A name that is not a usable text is none.
                    """"8": {"Id": 8, "Name": " ", "EventId": 905, "EventBonus": {"Global": [[91001, 500]]}}}""",
            )

        assertEquals(
            listOf(
                SchaleDbEventCurrency(8, 905, null, listOf(EventBonus(EventRunType.FIRST, Region.GLOBAL, 91001, 500))),
                SchaleDbEventCurrency(
                    9,
                    905,
                    "가짜 재화 셋",
                    listOf(
                        EventBonus(EventRunType.FIRST, Region.JP, 91018, 2000),
                        EventBonus(EventRunType.RERUN, Region.JP, 91017, 1500),
                    ),
                ),
            ),
            currencies,
        )
    }

    @Test
    fun `an items file without a bonus list, or none at all, is an event currency problem`() {
        val none = parse(SchaleDbFixtures.files().copy(items = SchaleDbFixtures.text("""{"1": {"Id": 1}}""")))
        assertNull(none.eventCurrencies)
        assertTrue(none.problems.any { it.source == SchaleDbScheduleParser.EVENT_CURRENCY })

        val missing = parse(SchaleDbFixtures.files().copy(items = OptionalFile.Unavailable("test")))
        assertNull(missing.eventCurrencies)
        assertTrue(missing.problems.any { it.source == SchaleDbScheduleParser.EVENT_CURRENCY })
    }

    private fun stages(events: String) = parse(SchaleDbFixtures.files(events = SchaleDbFixtures.text(events)))

    @Test
    fun `the fixture's Difficulty 1 and 2 stages are 퀘스트 and 챌린지, and Difficulty 0 is left out`() {
        val read = assertNotNull(parse().eventStages)

        assertEquals(
            listOf(
                SchaleDbEventStage(
                    9010101,
                    901,
                    EventStageKind.QUEST,
                    1,
                    "가짜 퀘스트 하나",
                    23,
                    Terrain.OUTDOOR,
                    listOf(EventStageArmor.LIGHT),
                    listOf(120, 1),
                    75,
                    null,
                    rewards = listOf(StageReward("item", 7001, 1, null, null, null, "default")),
                    enemies = listOf(StageEnemyPlace(0, 0, 9, mapOf("Minion" to 23))),
                ),
                SchaleDbEventStage(
                    9010102,
                    901,
                    EventStageKind.QUEST,
                    2,
                    "가짜 퀘스트 둘",
                    45,
                    Terrain.STREET,
                    listOf(EventStageArmor.HEAVY, EventStageArmor.LIGHT),
                    listOf(6, 5),
                    360,
                    3,
                ),
                SchaleDbEventStage(
                    9010201,
                    901,
                    EventStageKind.CHALLENGE,
                    1,
                    "가짜 챌린지",
                    50,
                    Terrain.INDOOR,
                    listOf(EventStageArmor.SPECIAL),
                    listOf(150, 1),
                    null,
                    null,
                ),
            ),
            read.stages,
        )
        assertEquals(emptyMap<Int, String>(), read.unread)
    }

    @Test
    fun `a stage row that does not read is unread, a rerun ID is its event's, a bad name is none`() {
        val read =
            assertNotNull(
                stages(
                    """{"Events": [], "Stages": {""" +
                        """"1": {"Id": 1, "EventId": 10905, "Difficulty": 2, "Stage": 3, "Name": " ", "Level": 9, """ +
                        """"Terrain": "Street", "ArmorTypes": ["LightArmor"], "StarCondition": ["x"], """ +
                        """"ChallengeCondition": [[1, 2], ["Turns", 4]]}, """ +
                        """"2": {"Id": 2, "EventId": 905, "Difficulty": 1, "Stage": 1, "Level": 9, """ +
                        """"Terrain": "Moon", """ +
                        """"ArmorTypes": ["LightArmor"]}, """ +
                        """"3": {"Id": 3, "EventId": 905, "Difficulty": 1, "Stage": 2, "Level": 9, """ +
                        """"Terrain": "Street", """ +
                        """"ArmorTypes": ["LightArmor", "Paper"]}}}""",
                ).eventStages,
            )

        assertEquals(
            listOf(
                SchaleDbEventStage(
                    stageId = 1,
                    eventId = 905,
                    kind = EventStageKind.CHALLENGE,
                    number = 3,
                    name = null,
                    level = 9,
                    terrain = Terrain.STREET,
                    armorTypes = listOf(EventStageArmor.LIGHT),
                    starCondition = null,
                    challengeSeconds = null,
                    challengeTurns = 4,
                ),
                // An armour we have no code for is kept by its name.
                SchaleDbEventStage(
                    stageId = 3,
                    eventId = 905,
                    kind = EventStageKind.QUEST,
                    number = 2,
                    name = null,
                    level = 9,
                    terrain = Terrain.STREET,
                    armorTypes = listOf(EventStageArmor.LIGHT),
                    starCondition = null,
                    challengeSeconds = null,
                    challengeTurns = null,
                    otherArmor = listOf("Paper"),
                ),
            ),
            read.stages,
        )
        assertEquals(setOf(2), read.unread.keys)
    }

    // The shapes of the real 챌린지 rows (SchaleDB 2026-12-24), in made-up rows.
    private val shapes =
        """{"Events": [], "Stages": {""" +
            """"1": {"Id": 1, "EventId": 905, "Difficulty": 2, "Stage": "EX", "Name": "가짜 EX", "Level": 90, """ +
            """"Terrain": "Indoor", "ArmorTypes": ["HeavyArmor"], "StarCondition": [180, 1]}, """ +
            """"2": {"Id": 2, "EventId": 905, "Difficulty": 2, "Stage": 2, "Level": 70, "Terrain": "Street", """ +
            """"ArmorTypes": ["Normal", "LightArmor"]}, """ +
            """"3": {"Id": 3, "Field": true, "EventId": 906, "Difficulty": 2, "Area": 3, "Level": 50, """ +
            """"Terrain": "Indoor", "ArmorTypes": ["LightArmor"]}, """ +
            """"4": {"Id": 4, "EventId": 905, "Difficulty": 2, "Stage": 1, "Level": 60, "Terrain": "Outdoor", """ +
            """"ArmorTypes": []}}}"""

    @Test
    fun `an EX stage keeps its label, Normal armour is 일반, a field row keeps its area, no armour is none`() {
        val read = assertNotNull(stages(shapes).eventStages)

        assertEquals(emptyMap<Int, String>(), read.unread)
        val byId = read.stages.associateBy { it.stageId }
        assertEquals(listOf(null to "EX"), listOf(byId.getValue(1).let { it.number to it.stageLabel }))
        assertEquals(listOf(EventStageArmor.NORMAL, EventStageArmor.LIGHT), byId.getValue(2).armorTypes)
        assertEquals(emptyList(), byId.getValue(2).otherArmor)
        assertEquals(3, byId.getValue(3).area)
        assertNull(byId.getValue(3).number)
        assertEquals(emptyList(), byId.getValue(4).armorTypes)
        assertEquals(1, byId.getValue(4).number)
    }

    @Test
    fun `an unread stage row says why, and long names or an unknown label are problems`() {
        val long = "가".repeat(101)
        val longArmor = "A".repeat(17)
        val schedule =
            stages(
                """{"Events": [], "Stages": {""" +
                    """"1": {"Id": 1, "EventId": 905, "Difficulty": 1, "Stage": 1, "Level": 9, "Terrain": "Moon", """ +
                    """"ArmorTypes": []}, """ +
                    """"2": {"Id": 2, "EventId": 905, "Difficulty": 1, "Stage": 2, "Terrain": "Street", """ +
                    """"ArmorTypes": []}, """ +
                    """"3": {"Id": 3, "EventId": 905, "Difficulty": 1, "Stage": 3, "Level": 9, "Name": "$long", """ +
                    """"Terrain": "Street", "ArmorTypes": []}, """ +
                    // An armour name over the 16 characters other_armor keeps does not read.
                    """"4": {"Id": 4, "EventId": 905, "Difficulty": 1, "Stage": 4, "Level": 9, """ +
                    """"Terrain": "Street", "ArmorTypes": ["$longArmor"]}, """ +
                    // A label other than "EX" is stored, and said, as the API does not show it.
                    """"5": {"Id": 5, "EventId": 905, "Difficulty": 2, "Stage": "SP", "Level": 9, """ +
                    """"Terrain": "Street", "ArmorTypes": []}}}""",
            )
        val read = assertNotNull(schedule.eventStages)

        assertEquals(mapOf(1 to "Terrain", 2 to "Level", 4 to "ArmorTypes"), read.unread)
        assertEquals(listOf(3, 5), read.stages.map { it.stageId })
        assertNull(read.stages.first().name)
        val lines = schedule.problems.filter { it.source == SchaleDbScheduleParser.EVENT_STAGE }.map { it.message }
        assertEquals(
            listOf(
                "events: 3 stage rows not read: 1 (Terrain), 2 (Level), 4 (ArmorTypes)",
                "events: stage 3 has a name over 100 characters",
                "events: stage 5 has a Stage label we do not show: SP",
                // None of these rows lists a reward or an enemy.
                "events: no stage gives a reward: the stored stay",
                "events: no stage gives an enemy: the stored stay",
            ),
            lines,
        )
    }

    @Test
    fun `stages that do not read are an event stage problem, and no file or no Stages key is none`() {
        val files =
            listOf(
                """{"Events": [], "Stages": []}""",
                """{"Events": [], "Stages": {"1": {"Id": 1, "Difficulty": 1}}}""",
            )
        for (events in files) {
            val schedule = stages(events)
            assertNull(schedule.eventStages)
            assertTrue(schedule.problems.any { it.source == SchaleDbScheduleParser.EVENT_STAGE }, events)
        }
        val noKey = stages("""{"Events": []}""")
        assertNull(noKey.eventStages)
        assertTrue(noKey.problems.none { it.source == SchaleDbScheduleParser.EVENT_STAGE })
        val missing = parse(SchaleDbFixtures.files(events = OptionalFile.Unavailable("test")))
        assertNull(missing.eventStages)
        assertTrue(missing.problems.none { it.source == SchaleDbScheduleParser.EVENT_STAGE })
    }

    @Test
    fun `Versions tells the runs, an unread rerun keeps the first run, and left-out rewards are counted`() {
        val reward =
            """"Rewards": [{"Type": "Item", "Id": 7, "Amount": 1}, {"Type": "Sticker", "Id": 1, "Amount": 1}], """
        val enemy = """"Formations": [{"Id": 1, "LevelMinion": 9, "EnemyList": [9]}]"""
        val base = """"EventId": 905, "Level": 9, "Terrain": "Street", "ArmorTypes": []"""
        val schedule =
            stages(
                """{"Events": [], "Stages": {""" +
                    """"1": {"Id": 1, "Difficulty": 2, "Stage": 1, $base, "Versions": ["Rerun"], $reward$enemy}, """ +
                    """"2": {"Id": 2, "Difficulty": 1, "Stage": 1, $base, "Versions": ["Original", "Rerun"], """ +
                    """$reward$enemy, "VersionData": {"Rerun": {"Terrain": "Moon"}}}, """ +
                    """"3": {"Id": 3, "Difficulty": 1, "Stage": 2, $base, "Versions": ["Later"]}, """ +
                    """"4": {"Id": 4, "Difficulty": 1, "Stage": 3, $base}}}""",
            )
        val read = assertNotNull(schedule.eventStages)

        assertEquals(mapOf(3 to "Versions"), read.unread)
        assertEquals(
            listOf(Triple(1, false, true), Triple(2, true, true), Triple(4, true, false)),
            read.stages.map { Triple(it.stageId, it.inFirst, it.inRerun) },
        )
        val both = read.stages.first { it.stageId == 2 }
        assertNull(both.rerun)
        assertEquals("Terrain", both.rerunUnread)
        assertEquals(listOf(StageReward("item", 7, 1, null, null, null, "default")), both.rewards)
        assertEquals(1, both.skippedRewards)
        assertEquals(
            listOf(
                "events: 1 stage rows not read: 3 (Versions)",
                "events: stage 2's rerun not read (Terrain): its stored rerun stays",
                "events: 2 stage rewards left out (unknown Type or shape)",
            ),
            schedule.problems.filter { it.source == SchaleDbScheduleParser.EVENT_STAGE }.map { it.message },
        )
    }
}
