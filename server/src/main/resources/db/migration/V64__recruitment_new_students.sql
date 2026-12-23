-- 내 모집 기록, New students and 내 학생 (old-rule plan 7.3).

-- Asking to add a record's New students to 내 학생 after a save: 'ask' (매번 묻기) or 'auto' (바로 추가).
alter table users add column recruitment_add_new_students text not null default 'ask',
  add constraint users_recruitment_add_new_students_check
    check (recruitment_add_new_students in ('ask', 'auto'));

-- The student was offered for 내 학생 after a save of this record (added or skipped), so a later edit
-- does not offer it again. Kept, like is_new, on the student's first row.
alter table recruitment_record_students add column add_offered boolean not null default false;
