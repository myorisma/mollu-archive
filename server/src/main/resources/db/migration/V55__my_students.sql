-- 내 학생 (spec 6.2, 6.6; my students plan 2, 3, 6).

-- A member's owned students with the tactic member spec values (spec 6.3; ranges 6.5, checked by the
-- server), each may be empty. recruited_on: 모집한 날, may be empty. Leaving deletes the rows.
create table member_students (
  user_id            bigint      not null references users (id) on delete cascade,
  student_id         int         not null references students (id),
  level              smallint,
  star               smallint,
  weapon_star        smallint,
  weapon_level       smallint,
  skill_ex           smallint,
  skill_basic        smallint,
  skill_enhanced     smallint,
  skill_sub          smallint,
  equipment_tier1    smallint,
  equipment_tier2    smallint,
  equipment_tier3    smallint,
  unique_item_tier   smallint,
  bond_rank          smallint,
  potential_max_hp   smallint,
  potential_attack   smallint,
  potential_healing  smallint,
  recruited_on       date,
  updated_at         timestamptz not null,
  primary key (user_id, student_id)
);

-- Deleting a student checks this.
create index member_students_student_idx on member_students (student_id);

-- The position from SchaleDB Position; empty until the next import.
alter table students add column position varchar(8);
alter table students add constraint students_position_check check (position in ('front', 'middle', 'back'));

-- NEW: the student was not in 내 학생 when it first entered the record; carried by student ID across
-- every rewrite of the record's rows, never derived again (plan 6).
alter table recruitment_record_students add column is_new boolean not null default false;
