-- 미래시: a welfare (배포) student belongs to the event that gives it, never to a pickup (plan 4.3).
-- SchaleDB has no field naming that event; the import takes the earliest opening event (its first
-- run in Japan) whose currency lists the student among its bonus students (items.min.json
-- `EventBonus.Jp`). A welfare student is one with `IsLimited` 2 at the Japan slot.
--
-- The schedule import keeps the set equal to what it reads on each run that reads it (rows added,
-- changed or removed); a run that cannot read the items file leaves the rows as they are (an ERROR
-- line). No foreign key, as jp_only_time_attacks: the event may not be in game_events yet.
create table welfare_students (
  student_id int          primary key,
  event_id   int          not null,
  created_at timestamptz  not null,
  updated_at timestamptz  not null,
  constraint welfare_students_id_check check (student_id > 0 and event_id > 0)
);
