-- The common block '퇴각' (user decision 2026-12-11), last in the palette after V6's seven.
--
-- A fixed ID below the boss gimmicks' range (101 and up), as V6's, so that documents point at the
-- same number in development and production. A row that already has ID 8 makes this migration fail instead of overwriting it quietly.
insert into gimmicks (id, boss_key, name, category, player_action, arrow_before, display_order, active,
                      created_at, updated_at) values
  (8, null, '퇴각', null, true, true, 8, true, now(), now());

-- The identity does not move for a row inserted with its own ID: past the largest ID, as V6 does.
select setval(pg_get_serial_sequence('gimmicks', 'id'), greatest((select max(id) from gimmicks), 8));
