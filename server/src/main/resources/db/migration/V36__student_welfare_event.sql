-- 미래시: the event a welfare (배포) student is given away in (spec 6.2, plan 4.3). SchaleDB has no
-- field naming it; the schedule import takes the earliest opening event (its first run in Japan)
-- whose items.min.json currency lists the student in `EventBonus.Jp`. Set only for welfare
-- students, empty when no currency lists the student. A run that cannot read the items file keeps
-- the stored values (an ERROR line). No foreign key: the event may not be in game_events yet.
alter table students add column welfare_event_id int;
alter table students add constraint students_welfare_event_id_check check (welfare_event_id > 0);
