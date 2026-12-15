-- 부대 퇴각 and 퇴각 (spec 6.2, 6.3, 6.5; user decision 2026-12-15).
--
-- A gimmick block may name one student only when its gimmick has the student target flag. The
-- common block of V30 (ID 8) becomes 부대 퇴각 with its other values as they were; documents point
-- at the ID, so existing tactics read the new name. The new 퇴각 is one student's retreat: not a
-- player action, no arrow, right after 부대 퇴각.
alter table gimmicks add column student_target boolean not null default false;

update gimmicks set name = '부대 퇴각', updated_at = now() where id = 8;

-- A fixed ID in the common block range, as V30's; a row that already has ID 9 makes this fail.
insert into gimmicks (id, boss_key, name, category, player_action, arrow_before, student_target, display_order,
                      active, created_at, updated_at) values
  (9, null, '퇴각', null, false, false, true, 9, true, now(), now());

-- The identity never moves down, as in V30.
select setval(pg_get_serial_sequence('gimmicks', 'id'), greatest(
  (select max(id) from gimmicks),
  (select coalesce(last_value, 0) from pg_sequences
    where format('%I.%I', schemaname, sequencename)::regclass
          = pg_get_serial_sequence('gimmicks', 'id')::regclass),
  9));
