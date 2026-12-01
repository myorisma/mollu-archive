-- Step 8, editor basics (plan docs/plans/2026-11-28-step8-editor-basics.md, section 3.6; spec 6.2).
--
-- What changed since V5: V5's header says the gimmicks' initial rows and the palette API arrive in
-- step 10. The common blocks' initial rows and the palette API moved to step 8 (plan 4.12, detail
-- 1); the boss gimmicks' initial rows stay in step 10. V5 is left as it is: editing an applied
-- migration breaks Flyway's checksum.

-- An arrow drawn before the block: "after the thing before it is done" (plan 4.12, detail 4).
-- Existing rows get false.
alter table gimmicks add column arrow_before boolean not null default false;

-- The common blocks' initial rows (plan 4.12, detail 1; checked 2026-11-28), in palette order.
-- Fixed IDs, so that documents point at the same numbers in development and production. A row
-- that already has one of these IDs makes this migration fail instead of overwriting it quietly;
-- the rows put in by hand in step 7 (31, 32) do not collide. player_action is a proposal
-- waiting for a check (plan section 10).
insert into gimmicks (id, boss_key, name, category, player_action, arrow_before, display_order, active,
                      created_at, updated_at) values
  (1, null, '퍼즈컨',      null, true,  true,  1, true, now(), now()),
  (2, null, '오토',        null, true,  false, 2, true, now(), now()),
  (3, null, '그로기',      null, false, true,  3, true, now(), now()),
  (4, null, '코감',        null, false, true,  4, true, now(), now()),
  (5, null, '코감 적용 후', null, false, false, 5, true, now(), now()),
  (6, null, '코감 적용 전', null, false, false, 6, true, now(), now()),
  (7, null, '재장전 캔슬',  null, true,  true,  7, true, now(), now());

-- The identity does not move for rows inserted with their own ID. Past the largest ID, so that the
-- next generated one collides neither with these rows nor with rows already there (step 7's 31, 32).
select setval(pg_get_serial_sequence('gimmicks', 'id'), greatest((select max(id) from gimmicks), 7));

-- The form number of a student with two forms (plan 4.12, detail 8): 1 or 2, null without forms.
-- The import leaves it empty; the base data corrections fill it (spec 6.2).
alter table students add column form_no smallint;
alter table students add constraint students_form_no_check check (form_no between 1 and 2);
