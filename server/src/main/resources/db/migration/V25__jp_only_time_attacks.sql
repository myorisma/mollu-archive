-- 미래시: the Joint Firing Drills SchaleDB has made public only in Japan (plan 4.1 table and 4.3).
-- A drill is Japan-only when its raids.min.json `TimeAttack` entry has `IsReleased` true for Japan
-- and false for Global. The forecast shows each one in "날짜 예상 전" without a date, from the first
-- day, until it is recorded or confirmed. Judged by SchaleDB's publication, not by our record.
--
-- The base data import keeps the set equal to the list on each run that reads it (rows added,
-- changed or removed); a run that cannot read the list leaves the rows as they are (an ERROR line).
-- details: the `time_attack` details as schedule_observations keeps them (timeAttackId,
-- dungeonType, terrain, armorTypes).
create table jp_only_time_attacks (
  time_attack_id int          primary key,
  details        jsonb        not null,
  created_at     timestamptz  not null,
  updated_at     timestamptz  not null,
  constraint jp_only_time_attacks_id_check check (time_attack_id > 0)
);
