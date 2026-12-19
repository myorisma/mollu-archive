-- 내 모집 기록, base data (recruitment record plan 3.2, 8, 9; spec 6.2).

-- The initial ★ from SchaleDB StarGrade; empty until the next import. The ★3 checks of the records
-- and the banners read it.
alter table students add column star_grade smallint;
alter table students add constraint students_star_grade_check check (star_grade between 1 and 3);

-- The banner import upserts by source notice and pickup student (plan 9 step 5).
alter table recruitment_banners
  add constraint recruitment_banners_source_student_key unique (source_url, pickup_student_id);

-- A ★3 row keeps its tag when an admin correction takes it out of the pickup set, so a correction
-- back restores the member's own or pinned tag (PR 288 review). The tag no longer needs the pickup flag.
alter table recruitment_record_students drop constraint recruitment_record_students_tag_check;
alter table recruitment_record_students add constraint recruitment_record_students_tag_check check (
  pity_tag in ('natural', 'half', 'ceiling') or pity_tag is null);
