-- The 명함 background `student` (the 당번 학생's upper-body picture) is removed (spec 6.2,
-- 2026-12-18): stored values become the default sky, and the value is no longer allowed.
update users set namecard_background = 'sky' where namecard_background = 'student';
alter table users drop constraint users_namecard_background_check;
alter table users add constraint users_namecard_background_check
  check (namecard_background in ('sky', 'sunset', 'night', 'triangles', 'plate'));
