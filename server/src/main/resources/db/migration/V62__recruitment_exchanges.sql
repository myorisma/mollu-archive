-- 내 모집 기록, the old rule before 2026-11-10 11:00 KST (old-rule plan 3): 1 모집 포인트 per pull,
-- one pool per period, 200 points per exchange of one pickup student of the period, no cap.

-- One exchange per row, in the member's order. The points are computed from the records, never
-- stored; an exchange beyond floor(points / 200) is a warning, not a refusal.
create table recruitment_exchanges (
  user_id    bigint      not null references users (id) on delete cascade,
  period_id  bigint      not null references recruitment_periods (id) on delete cascade,
  position   smallint    not null,
  student_id int         not null references students (id),
  created_at timestamptz not null,
  primary key (user_id, period_id, position)
);

-- Deleting a period or a student checks these.
create index recruitment_exchanges_period_idx on recruitment_exchanges (period_id);
create index recruitment_exchanges_student_idx on recruitment_exchanges (student_id);

-- "이 기간의 교환 학생을 확인해 주세요" (plan 3.4): a period whose typed 천장 tags this migration
-- cleared. Saving the period's exchanges removes the row.
create table recruitment_exchange_checks (
  user_id   bigint not null references users (id) on delete cascade,
  period_id bigint not null references recruitment_periods (id) on delete cascade,
  primary key (user_id, period_id)
);

-- The data change below is plain PostgreSQL, which the jOOQ schema reader skips.
/* [jooq ignore start] */

-- The records of the periods before the change (plan 3.4).
create temporary table old_rows on commit drop as
select r.id as record_id, r.user_id, b.period_id, s.position, s.student_id, s.pity_tag
from recruitment_records r
join recruitment_banners b on b.id = r.banner_id
join recruitment_periods p on p.id = b.period_id
join recruitment_record_students s on s.record_id = r.id
where p.ends_at <= timestamptz '2026-11-10 02:00:00+00';

-- A member's period with exactly one copy tagged 천장, that copy a pickup of one of the period's
-- banners (either 폼 of it): that copy becomes the period's exchange and leaves the pulled students.
create temporary table lone_ceilings on commit drop as
select o.record_id, o.user_id, o.period_id, o.position, o.student_id
from old_rows o
where o.pity_tag = 'ceiling'
  and (select count(*) from old_rows c
       where c.user_id = o.user_id and c.period_id = o.period_id and c.pity_tag = 'ceiling') = 1
  and exists (
    select 1 from recruitment_banners b
    left join students st on st.id = o.student_id
    where b.period_id = o.period_id
      and (o.student_id in (b.pickup_student_id, b.second_pickup_student_id)
           or st.linked_student_id in (b.pickup_student_id, b.second_pickup_student_id)
           or exists (select 1 from students x
                      where x.linked_student_id = o.student_id
                        and x.id in (b.pickup_student_id, b.second_pickup_student_id))));

insert into recruitment_exchanges (user_id, period_id, position, student_id, created_at)
select user_id, period_id, 0, student_id, now() from lone_ceilings;

delete from recruitment_record_students s
using lone_ceilings l
where s.record_id = l.record_id and s.position = l.position;

update recruitment_records r
set star3_count = greatest(r.star3_count - 1, 0)
from lone_ceilings l
where r.id = l.record_id and not r.students_unnamed;

-- Every other period with a 천장 tag: cleared, and the member is asked to check it.
insert into recruitment_exchange_checks (user_id, period_id)
select distinct o.user_id, o.period_id
from old_rows o
where o.pity_tag = 'ceiling'
  and not exists (select 1 from lone_ceilings l where l.user_id = o.user_id and l.period_id = o.period_id);

-- No 반천장 or 천장 then: a pulled pickup copy is 그냥 나옴, and nothing is manual.
update recruitment_record_students s
set pity_tag = case when s.pickup then 'natural' end, tag_source = 'auto'
where s.record_id in (select distinct record_id from old_rows);

update recruitment_records r
set pity_mode = 'auto', manual_half_failures = null, derived_half_failures = null, own_choice = false,
    start_stack = null, start_stack_typed = false, end_stack = null, rule_version = 2
from recruitment_banners b
join recruitment_periods p on p.id = b.period_id
where b.id = r.banner_id and p.ends_at <= timestamptz '2026-11-10 02:00:00+00';

/* [jooq ignore stop] */
