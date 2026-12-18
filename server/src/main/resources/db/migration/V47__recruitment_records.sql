-- 내 모집 기록 (spec 6.2, 6.6; recruitment record plan 3.2, 4.2, 8): the Korean pickup banners
-- grouped by period, a member's records of them, and the member's 천장 calculation setting.

-- One pickup period: the banners that share 모집 마일리지 (same Korean start and end).
create table recruitment_periods (
  id         bigint       generated always as identity primary key,
  starts_at  timestamptz  not null,
  ends_at    timestamptz  not null,
  constraint recruitment_periods_time_check check (starts_at < ends_at),
  constraint recruitment_periods_time_key unique (starts_at, ends_at)
);

-- One pickup student tab of a notice (plan 3.1). Facts copied from official notices only (spec
-- 11.2). Its times are its period's.
-- - event_id: the run's own game_events ID (a rerun run's own ID, 10000 and up); empty for a rerun
--   with no event. No foreign key: game_events is keyed by (event_id, run_type), and the event may
--   not be imported yet.
-- - second_pickup_student_id: only for a launch-era tab with two students (plan 3.1).
-- - stack_scope: 'regular' 통상 스택, 'special' 한정 스택, 'none' no counter.
create table recruitment_banners (
  id                       bigint       generated always as identity primary key,
  period_id                bigint       not null references recruitment_periods (id),
  type                     varchar(16)  not null,
  rerun                    boolean      not null,
  event_id                 int,
  pickup_student_id        int          not null references students (id),
  second_pickup_student_id int          references students (id),
  stack_scope              varchar(16)  not null,
  source_url               varchar(500) not null,
  created_at               timestamptz  not null,
  updated_at               timestamptz  not null,
  constraint recruitment_banners_type_check check (
    type in ('pickup', 'special_pickup', 'fes', 'recollect', 'encore')),
  constraint recruitment_banners_scope_check check (stack_scope in ('regular', 'special', 'none')),
  constraint recruitment_banners_event_check check (event_id is null or event_id > 0),
  constraint recruitment_banners_second_check check (second_pickup_student_id <> pickup_student_id)
);
create index recruitment_banners_period_idx on recruitment_banners (period_id);

-- One record per member per banner (plan 4.1, 4.2). Derived values are stored with the rule
-- version (plan 4.2). Limits: spec 6.5.
-- - start_stack: the start stack used, typed or prefilled; start_stack_typed: the member typed one
--   that differs from the prefill, so a recompute of the prefills leaves it.
-- - pity_mode: the mode of the last calculation; manual_half_failures: the member's own 반천장 실패
--   count (empty: none of their own); derived_half_failures: the rule's (empty: not computable).
-- - own_choice: saved after 직접 고르기, manual even with the rule's values; turning the setting back
--   on clears it. Own values equal to the rule's are not stored (plan 4.2).
create table recruitment_records (
  id                    bigint       generated always as identity primary key,
  user_id               bigint       not null references users (id) on delete cascade,
  banner_id             bigint       not null references recruitment_banners (id),
  gem_pulls             int          not null,
  ticket_pulls          int          not null,
  free_pulls            int          not null,
  star3_count           int          not null,
  students_unnamed      boolean      not null,
  start_stack           smallint,
  start_stack_typed     boolean      not null,
  end_stack             smallint,
  pity_mode             varchar(8)   not null,
  manual_half_failures  smallint,
  derived_half_failures smallint,
  own_choice            boolean      not null,
  memo                  varchar(500),
  rule_version          smallint     not null,
  created_at            timestamptz  not null,
  updated_at            timestamptz  not null,
  constraint recruitment_records_member_banner_key unique (user_id, banner_id),
  constraint recruitment_records_pulls_check check (
    gem_pulls between 0 and 9999 and ticket_pulls between 0 and 9999 and free_pulls between 0 and 9999),
  constraint recruitment_records_star3_check check (
    star3_count between 0 and gem_pulls + ticket_pulls + free_pulls),
  constraint recruitment_records_stack_check check (
    (start_stack is null or start_stack between 0 and 199) and (end_stack is null or end_stack between 0 and 199)),
  constraint recruitment_records_mode_check check (pity_mode in ('auto', 'manual')),
  constraint recruitment_records_failures_check check (
    (manual_half_failures is null or manual_half_failures >= 0) and
    (derived_half_failures is null or derived_half_failures >= 0))
);

-- Deleting a banner or a student checks these.
create index recruitment_records_banner_idx on recruitment_records (banner_id);

-- One row per ★3 obtained (a duplicate is two rows). pickup: a copy of this banner's own pickup
-- student. pity_tag only on pickup rows; tag_source 'manual' when the member chose it.
create table recruitment_record_students (
  record_id  bigint      not null references recruitment_records (id) on delete cascade,
  position   smallint    not null,
  student_id int         not null references students (id),
  pickup     boolean     not null,
  pity_tag   varchar(8),
  tag_source varchar(8)  not null,
  primary key (record_id, position),
  constraint recruitment_record_students_tag_check check (
    pity_tag in ('natural', 'half', 'ceiling') and pickup or pity_tag is null),
  constraint recruitment_record_students_source_check check (tag_source in ('auto', 'manual'))
);

create index recruitment_record_students_student_idx on recruitment_record_students (student_id);

-- The member's 천장 calculation setting (plan 5).
alter table users add column recruitment_pity_auto boolean not null default true;
