-- 미래시: a recorded round may have no end. SchaleDB writes "no end" as a close of 2100-01-01
-- 00:00 UTC; the import stores that as null, and the forecast keeps such a round 14 days (plan
-- section 5), as it does an event made permanent. The period check still holds when there is an
-- end (a null end makes it unknown, which passes).
alter table schedule_observations alter column ends_at drop not null;
