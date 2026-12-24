-- 보스 스킬 (spec 11.1 "Exception: boss skill text", design standard 88.6): each boss's skill names
-- and descriptions from SchaleDB raids.min.json (`RaidSkillList` → `RaidSkills`), in SchaleDB's
-- order (position from 0), written by the base data import. None while game_text_hidden scope
-- 'boss_skills' is on; the operations doc clears them with one delete.
create table boss_skills (
  boss_key    varchar(32)  not null references bosses (key) on delete cascade,
  position    int          not null,
  name        varchar(100) not null,
  description text         not null,
  primary key (boss_key, position),
  constraint boss_skills_position_check check (position >= 0)
);

alter table operation_flags drop constraint operation_flags_scope_check;
alter table operation_flags add constraint operation_flags_scope_check check (
  (flag = 'game_text_hidden'
    and scope in ('skills', 'weapon', 'profile', 'equipment', 'gear', 'gifts', 'currencies', 'boss_skills'))
  or (flag <> 'game_text_hidden' and (scope = '' or scope like '%/'))
);
