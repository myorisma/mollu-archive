-- 내 모집 기록, New on the old rule's exchanged students (old-rule plan 12.1, 12.2), as on
-- recruitment_record_students: both kept on the student's first row of the period. Exchanges saved
-- before start without New, because what the member had then is not known.
alter table recruitment_exchanges
  add column is_new boolean not null default false,
  add column add_offered boolean not null default false;
