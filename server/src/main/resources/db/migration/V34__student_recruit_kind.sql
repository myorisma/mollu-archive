-- How a student is recruited, for the 미래시 pickup band (design standard 43.5 item 6: "신규 한정",
-- "복각 배포"). The import sets it from SchaleDB `IsLimited` at the global slot: 0 regular (통상),
-- 1 limited (한정), 2 welfare (배포, given away rather than recruited), 3 fes (페스), 4 archive
-- (a launch-era student moved out of the regular pool). Null when the source has no known value;
-- the band then shows the run alone.
alter table students add column recruit_kind varchar(16);
alter table students add constraint students_recruit_kind_check
  check (recruit_kind in ('regular', 'limited', 'welfare', 'fes', 'archive'));
