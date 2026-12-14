-- 내 정보's 명함 (spec 6.2, 2026-12-14): the member's 당번 학생, the game's 친구 코드 and 회원 코드
-- (typed by the member, stored trimmed, without spaces and in upper case), the card's background,
-- and its 대표 대사 (the 당번's recruit line, the member's own line, or none). All owner-only.
alter table users add column duty_student_id int references students (id) on delete set null;
alter table users add column friend_code varchar(12);
alter table users add column member_code varchar(16);
alter table users add column namecard_background varchar(16) not null default 'sky';
alter table users add column namecard_line_mode varchar(16) not null default 'official';
alter table users add column namecard_line varchar(40);
-- The formats are AI picks until the user confirms the lengths (spec 6.2).
alter table users add constraint users_friend_code_check check (friend_code ~ '^[A-Z]{6,12}$');
alter table users add constraint users_member_code_check check (member_code ~ '^[A-Z0-9]{10,16}$');
alter table users add constraint users_namecard_background_check
  check (namecard_background in ('sky', 'sunset', 'night', 'triangles', 'plate', 'student'));
alter table users add constraint users_namecard_line_mode_check
  check (namecard_line_mode in ('official', 'custom', 'hidden'));

-- The student's recruit line (모집 대사), the 명함's official 대표 대사 (spec 11.1 "Exception: the 명함
-- recruit line"). Written by the import for Global students only, never in the `source` jsonb.
-- Cleared, and no longer written, while the flag `official_lines_hidden` is on (operations doc
-- "Taking the 명함 recruit lines down").
alter table students add column official_line text;
alter table operation_flags drop constraint operation_flags_flag_check;
alter table operation_flags add constraint operation_flags_flag_check
  check (flag in ('assets_taken_down', 'official_lines_hidden'));
