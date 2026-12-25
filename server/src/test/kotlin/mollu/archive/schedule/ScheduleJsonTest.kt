package mollu.archive.schedule

import mollu.archive.basedata.ArmorType
import mollu.archive.basedata.BossAttackType
import mollu.archive.basedata.Terrain
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The strict mapper of schedule details (plan 3.2; test list of plan 8, "세부 칸 검사"). */
class ScheduleJsonTest {
    @Test
    fun `each kind's details write and read back equal`() {
        val all =
            listOf(
                PickupDetails(listOf(91018, 91001), PickupRunType.FIRST),
                MainStoryDetails(1, "Vol.1 가짜 편", 3),
                MainStoryDetails(
                    2,
                    "Vol.2 가짜 편",
                    1,
                    MainStoryHalf.FIRST,
                    "가짜 제목",
                    "仮編",
                    "仮の題",
                    "stories/main-volume/vol-4",
                ),
                // From 2026-12-22 a chapter key art (spec 11.1); the older volume key above still reads.
                MainStoryDetails(2, "Vol.2 가짜 편", 1, pictureKey = "stories/main-chapter/kr-p2-vol2-test-c1"),
                TimeAttackDetails(1, DungeonType.ESCORT, Terrain.INDOOR, listOf(ArmorType.HEAVY)),
                TimeAttackDetails(null, DungeonType.SHOOTING, Terrain.STREET, listOf(ArmorType.LIGHT)),
                MultiFloorRaidDetails(1000001, Terrain.OUTDOOR, listOf(ArmorType.SPECIAL), "테스트층보스"),
                MultiFloorRaidDetails(1000002, Terrain.INDOOR, listOf(ArmorType.HEAVY), null, "tiphareth"),
                TimeAttackDetails(
                    2,
                    DungeonType.DEFENSE,
                    Terrain.OUTDOOR,
                    listOf(ArmorType.LIGHT),
                    BossAttackType.NORMAL,
                ),
                MultiFloorRaidDetails(
                    1000003,
                    Terrain.STREET,
                    listOf(ArmorType.ELASTIC),
                    null,
                    "set",
                    BossAttackType.PIERCE,
                ),
            )
        for (details in all) {
            val kind = ScheduleJson.kindOf(details)
            assertEquals(details, ScheduleJson.read(kind, ScheduleJson.write(details)))
        }
        assertEquals(
            """{"studentIds":[91018,91001],"runType":"first"}""",
            ScheduleJson.write(PickupDetails(listOf(91018, 91001), PickupRunType.FIRST)),
        )
        assertEquals("""{"part":1,"volume":"Vol.1","chapter":2}""", ScheduleJson.write(MainStoryDetails(1, "Vol.1", 2)))
    }

    @Test
    fun `an old row without an optional field reads it as null`() {
        // Written before bossName existed (plan 3.2: adding an optional field needs no migration).
        val old = """{"multiFloorRaidId": 1000002, "terrain": "outdoor", "armorTypes": ["heavy"]}"""

        val details = ScheduleJson.read(ScheduleKind.MULTI_FLOOR_RAID, old) as MultiFloorRaidDetails

        assertEquals(1000002, details.multiFloorRaidId)
        assertNull(details.bossName)
        assertNull(details.bossKey)
        assertNull(details.attackType)
        val drill = """{"timeAttackId": 1, "dungeonType": "escort", "terrain": "indoor", "armorTypes": ["heavy"]}"""
        assertNull((ScheduleJson.read(ScheduleKind.TIME_ATTACK, drill) as TimeAttackDetails).attackType)
    }

    @Test
    fun `unknown, missing and mistyped fields are rejected`() {
        val rejected =
            mapOf(
                "unknown field" to """{"studentIds": [1], "runType": "first", "note": "x"}""",
                "missing non-null field" to """{"studentIds": [1]}""",
                "missing list" to """{"runType": "rerun"}""",
                "text for a number" to """{"studentIds": ["1"], "runType": "first"}""",
                "float for a number" to """{"studentIds": [1.0], "runType": "first"}""",
                "null in a list" to """{"studentIds": [null], "runType": "first"}""",
                "null for a non-null field" to """{"studentIds": [1], "runType": null}""",
                "unknown code" to """{"studentIds": [1], "runType": "permanent"}""",
                "number for a code" to """{"studentIds": [1], "runType": 0}""",
                "a single value for a list" to """{"studentIds": 1, "runType": "first"}""",
                "duplicate key" to """{"studentIds": [1], "runType": "first", "runType": "rerun"}""",
                "trailing tokens" to """{"studentIds": [1], "runType": "first"} {}""",
                "empty list" to """{"studentIds": [], "runType": "first"}""",
                "repeated student" to """{"studentIds": [1, 1], "runType": "first"}""",
            )
        for ((case, json) in rejected) {
            assertThrows<UnreadableDetailsException>(case) { ScheduleJson.read(ScheduleKind.PICKUP, json) }
        }
    }

    /** Spec 6.2 v1.185: a 전술 대회 entry's season and optional map key. */
    @Test
    fun `a tactical challenge has a season and an optional map key of the twelve`() {
        for (details in listOf(TacticalChallengeDetails(3, "Street_02"), TacticalChallengeDetails(1, null))) {
            assertEquals(details, ScheduleJson.read(ScheduleKind.TACTICAL_CHALLENGE, ScheduleJson.write(details)))
        }
        assertEquals(Terrain.STREET, TacticalChallengeDetails(3, "Street_02").seasonTerrain)
        assertEquals(Terrain.INDOOR, TacticalChallengeDetails(3, "Indoor_04").seasonTerrain)
        assertEquals(null, TacticalChallengeDetails(3, null).seasonTerrain)
        for (json in listOf(
            """{"season": 0, "mapKey": null}""",
            """{"season": 3, "mapKey": "Street_05"}""",
            """{"season": 3, "mapKey": "street_01"}""",
            """{"season": 3, "mapKey": "Obscured"}""",
        )) {
            assertThrows<UnreadableDetailsException>(json) { ScheduleJson.read(ScheduleKind.TACTICAL_CHALLENGE, json) }
        }
    }

    /** Spec 4.1 "전술 대회 terrain": an entered terrain, written only when given, that agrees with the map. */
    @Test
    fun `a tactical challenge terrain is written only when given and agrees with the map key`() {
        val entered = TacticalChallengeDetails(11, null, terrain = Terrain.OUTDOOR)
        assertEquals("""{"season":11,"mapKey":null,"terrain":"outdoor"}""", ScheduleJson.write(entered))
        assertEquals(entered, ScheduleJson.read(ScheduleKind.TACTICAL_CHALLENGE, ScheduleJson.write(entered)))
        assertEquals(Terrain.OUTDOOR, entered.seasonTerrain)
        assertEquals(Terrain.STREET, TacticalChallengeDetails(4, "Street_02", terrain = Terrain.STREET).seasonTerrain)
        val old = """{"season": 3, "mapKey": null}"""
        assertNull((ScheduleJson.read(ScheduleKind.TACTICAL_CHALLENGE, old) as TacticalChallengeDetails).terrain)
        for (json in listOf(
            """{"season": 3, "mapKey": null, "terrain": "sky"}""",
            """{"season": 3, "mapKey": "Street_02", "terrain": "indoor"}""",
        )) {
            assertThrows<UnreadableDetailsException>(json) { ScheduleJson.read(ScheduleKind.TACTICAL_CHALLENGE, json) }
        }
    }

    @Test
    fun `a tactical challenge anchor writes only its one field and an old season reads without it`() {
        for (anchor in listOf(
            TacticalChallengeAnchor(eventId = 10300),
            TacticalChallengeAnchor(pickupStudents = listOf(501, 502)),
        )) {
            val details = TacticalChallengeDetails(20, null, anchor)
            assertEquals(details, ScheduleJson.read(ScheduleKind.TACTICAL_CHALLENGE, ScheduleJson.write(details)))
        }
        assertEquals(
            """{"season":20,"mapKey":null,"anchor":{"eventId":10300}}""",
            ScheduleJson.write(TacticalChallengeDetails(20, null, TacticalChallengeAnchor(eventId = 10300))),
        )
        assertEquals("""{"season":3,"mapKey":null}""", ScheduleJson.write(TacticalChallengeDetails(3, null)))
        val old = """{"season": 3, "mapKey": null}"""
        assertNull((ScheduleJson.read(ScheduleKind.TACTICAL_CHALLENGE, old) as TacticalChallengeDetails).anchor)
    }

    /** Home plan 3a: a maintenance window is its period only, so its details are empty. */
    @Test
    fun `a maintenance window has no details`() {
        assertEquals("{}", ScheduleJson.write(MaintenanceDetails))
        assertEquals(MaintenanceDetails, ScheduleJson.read(ScheduleKind.MAINTENANCE, "{}"))
        assertThrows<UnreadableDetailsException> { ScheduleJson.read(ScheduleKind.MAINTENANCE, """{"label": "점검"}""") }
    }

    /** Spec 6.2 v1.283: a campaign is one or more distinct areas and a multiplier from 2 to 9. */
    @Test
    fun `a campaign has distinct areas and a multiplier from 2 to 9`() {
        val details = CampaignDetails(listOf(CampaignArea.MISSION_NORMAL, CampaignArea.ACCOUNT_EXP), 2)
        assertEquals("""{"areas":["mission_normal","account_exp"],"multiplier":2}""", ScheduleJson.write(details))
        assertEquals(details, ScheduleJson.read(ScheduleKind.CAMPAIGN, ScheduleJson.write(details)))
        val rejected =
            listOf(
                """{"areas": [], "multiplier": 2}""",
                """{"areas": ["bounty", "bounty"], "multiplier": 2}""",
                """{"areas": ["bounty"], "multiplier": 1}""",
                """{"areas": ["bounty"], "multiplier": 10}""",
                """{"areas": ["Bounty"], "multiplier": 2}""",
                """{"areas": ["bounty"], "multiplier": "2"}""",
                """{"areas": ["bounty"]}""",
                """{"areas": ["bounty"], "multiplier": 2, "label": "x"}""",
            )
        for (json in rejected) {
            assertThrows<UnreadableDetailsException>(json) { ScheduleJson.read(ScheduleKind.CAMPAIGN, json) }
        }
    }

    /** Plan 4.8: a run's mode and its candidates, at least one, distinct, in the notice's order. */
    @Test
    fun `a recollect run has a mode and distinct candidates in order`() {
        val details = RecollectDetails(RecollectMode.ENCORE, listOf(2, 1))
        assertEquals("""{"mode":"encore","studentIds":[2,1]}""", ScheduleJson.write(details))
        assertEquals(details, ScheduleJson.read(ScheduleKind.RECOLLECT, ScheduleJson.write(details)))
        val rejected =
            listOf(
                """{"mode": "recollect", "studentIds": []}""",
                """{"mode": "recollect", "studentIds": [1, 1]}""",
                """{"mode": "recollect", "studentIds": [0]}""",
                """{"mode": "archive", "studentIds": [1]}""",
                """{"studentIds": [1]}""",
                """{"mode": "recollect", "studentIds": [1], "runType": "rerun"}""",
            )
        for (json in rejected) {
            assertThrows<UnreadableDetailsException>(json) { ScheduleJson.read(ScheduleKind.RECOLLECT, json) }
        }
    }

    @Test
    fun `the rules of the raid kinds are checked on reading`() {
        val timeAttack =
            mapOf(
                "two armor types" to
                    """{"timeAttackId":1,"dungeonType":"escort","terrain":"indoor","armorTypes":["heavy","light"]}""",
                "no armor type" to
                    """{"timeAttackId": 1, "dungeonType": "escort", "terrain": "indoor", "armorTypes": []}""",
                "number for a text code" to
                    """{"timeAttackId": 1, "dungeonType": "escort", "terrain": 1, "armorTypes": ["heavy"]}""",
                "SchaleDB spelling" to
                    """{"timeAttackId": 1, "dungeonType": "Escort", "terrain": "indoor", "armorTypes": ["heavy"]}""",
                "text for the ID" to
                    """{"timeAttackId": "1", "dungeonType": "escort", "terrain": "indoor", "armorTypes": ["heavy"]}""",
            )
        for ((case, json) in timeAttack) {
            assertThrows<UnreadableDetailsException>(case) { ScheduleJson.read(ScheduleKind.TIME_ATTACK, json) }
        }
        assertThrows<UnreadableDetailsException> {
            ScheduleJson.read(
                ScheduleKind.MULTI_FLOOR_RAID,
                """{"multiFloorRaidId": 1, "terrain": "street", "armorTypes": ["light"], "bossName": " "}""",
            )
        }
        // A pickup's details are not a time attack's.
        assertThrows<UnreadableDetailsException> {
            ScheduleJson.read(ScheduleKind.TIME_ATTACK, """{"studentIds": [1], "runType": "first"}""")
        }
    }

    @Test
    fun `every kind has a details type, and the record holds three`() {
        for (kind in ScheduleKind.entries) {
            assertEquals(kind, ScheduleJson.kindOf(ScheduleJson.read(kind, sample(kind))))
        }
        assertEquals(
            setOf(ScheduleKind.PICKUP, ScheduleKind.TIME_ATTACK, ScheduleKind.MULTI_FLOOR_RAID),
            ScheduleJson.RECORDED_KINDS,
        )
        assertEquals(ScheduleKind.MULTI_FLOOR_RAID, ScheduleKind.fromCode("multi_floor_raid"))
        assertNull(ScheduleKind.fromCode("future_kind"))
    }

    @Test
    fun `the confirmed schedule's kinds read their fields strictly`() {
        assertEquals(
            PickupDetails(listOf(1), PickupRunType.RERUN, eventBound = true),
            ScheduleJson.read(ScheduleKind.PICKUP, """{"studentIds": [1], "runType": "rerun", "eventBound": true}"""),
        )
        // eventBound is optional and not written when null, so the record's rows keep their shape.
        val unbound = ScheduleJson.read(ScheduleKind.PICKUP, """{"studentIds": [1], "runType": "first"}""")
        assertNull((unbound as PickupDetails).eventBound)
        assertEquals(
            EventDetails(10844, EventRunType.RERUN),
            ScheduleJson.read(ScheduleKind.EVENT, """{"eventId": 10844, "runType": "rerun"}"""),
        )
        assertEquals(
            GrandAssaultDetails("binah", Terrain.STREET, listOf(ArmorType.LIGHT, ArmorType.HEAVY)),
            ScheduleJson.read(
                ScheduleKind.GRAND_ASSAULT,
                """{"bossKey": "binah", "terrain": "street", "armorTypes": ["light", "heavy"]}""",
            ),
        )
        val rejected =
            listOf(
                ScheduleKind.MAIN_STORY to """{"part": 1, "volume": "", "chapter": 1}""",
                ScheduleKind.MAIN_STORY to """{"volume": "Vol.1", "chapter": 1}""",
                ScheduleKind.MAIN_STORY to """{"part": 0, "volume": "Vol.1", "chapter": 1}""",
                ScheduleKind.MAIN_STORY to """{"part": 1, "volume": "Vol.1", "chapter": 1, "half": "middle"}""",
                ScheduleKind.MAIN_STORY to """{"part": 1, "volume": "Vol.1", "chapter": 1, "pictureKey": "events/x"}""",
                ScheduleKind.MAIN_STORY to
                    """{"part": 1, "volume": "Vol.1", "chapter": 1, "pictureKey": "stories/main-chapter/Bad"}""",
                ScheduleKind.MAIN_STORY to """{"volume": 9, "chapter": 1}""",
                ScheduleKind.MAIN_STORY to """{"volume": "Vol.1"}""",
                ScheduleKind.EVENT to """{"eventId": 1, "runType": "later"}""",
                ScheduleKind.TOTAL_ASSAULT to """{"bossKey": " ", "terrain": "street"}""",
                ScheduleKind.GRAND_ASSAULT to """{"bossKey": "binah", "terrain": "street", "armorTypes": []}""",
                ScheduleKind.OTHER to """{"label": "${"가".repeat(41)}"}""",
                ScheduleKind.PICKUP to """{"studentIds": [1], "runType": "first", "eventBound": "yes"}""",
            )
        for ((kind, json) in rejected) {
            assertThrows<UnreadableDetailsException>(json) { ScheduleJson.read(kind, json) }
        }
    }

    private fun sample(kind: ScheduleKind): String =
        when (kind) {
            ScheduleKind.MAIN_STORY -> {
                """{"part": 2, "volume": "Vol.9", "chapter": 1, "half": "second", "chapterTitle": "가짜 제목", "volumeOriginal": "仮編", "chapterTitleOriginal": "仮の題", "pictureKey": "stories/main-volume/vol-4"}"""
            }

            ScheduleKind.EVENT -> {
                """{"eventId": null, "runType": "first"}"""
            }

            ScheduleKind.TIME_ATTACK -> {
                """{"timeAttackId": 1, "dungeonType": "escort", "terrain": "indoor", "armorTypes": ["heavy"]}"""
            }

            ScheduleKind.TOTAL_ASSAULT -> {
                """{"bossKey": "binah", "terrain": "outdoor"}"""
            }

            ScheduleKind.GRAND_ASSAULT -> {
                """{"bossKey": "binah", "terrain": "outdoor", "armorTypes": ["light"]}"""
            }

            ScheduleKind.MULTI_FLOOR_RAID -> {
                """{"multiFloorRaidId": 1, "terrain": "street", "armorTypes": ["light"]}"""
            }

            ScheduleKind.PICKUP -> {
                """{"studentIds": [1], "runType": "first"}"""
            }

            ScheduleKind.RECOLLECT -> {
                """{"mode": "encore", "studentIds": [2, 1]}"""
            }

            ScheduleKind.TACTICAL_CHALLENGE -> {
                """{"season": 3, "mapKey": "Outdoor_01"}"""
            }

            ScheduleKind.MAINTENANCE -> {
                "{}"
            }

            ScheduleKind.CAMPAIGN -> {
                """{"areas": ["bounty", "scrimmage"], "multiplier": 3}"""
            }

            ScheduleKind.OTHER -> {
                """{"label": "출석 이벤트"}"""
            }
        }
}
