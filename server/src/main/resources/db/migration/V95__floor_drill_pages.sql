-- The boss pages of 제약해제결전 and 종합전술시험 (plan 2026-12-28-boss-pages-floor-drill, design
-- standard 88.15): what SchaleDB raids.min.json gives per raid and per drill, written by the base
-- data import, which makes the tables follow SchaleDB's lists. A raid or drill that does not read
-- keeps its rows. The seasons are not here: they come from the schedule rows.

-- multi_floor_raids: one row per MultiFloorRaid ID. boss_key is the PathName stem (set, chokmah,
-- tiphareth), the page's key; two IDs (armor types) share one.
create table multi_floor_raids (
  raid_id    int          primary key,
  boss_key   varchar(32)  not null,
  name       varchar(100) not null,
  armor_type varchar(16)  not null,
  terrain    varchar(16)  not null,
  constraint multi_floor_raids_id_check check (raid_id > 0)
);

-- The 구간 of a raid (DifficultyStartFloor, RaidFloors[].Level, BulletType), position from 0: floors
-- from_floor to to_floor, their lowest and highest level and the attack type.
create table multi_floor_raid_sections (
  raid_id     int         not null references multi_floor_raids (raid_id) on delete cascade,
  position    smallint    not null,
  from_floor  smallint    not null,
  to_floor    smallint    not null,
  min_level   smallint    not null,
  max_level   smallint    not null,
  attack_type varchar(16) not null,
  primary key (raid_id, position),
  constraint multi_floor_raid_sections_floor_check check (from_floor between 1 and to_floor),
  constraint multi_floor_raid_sections_level_check check (min_level between 1 and max_level)
);

-- The boss skills of each 구간 (RaidSkillList → RaidSkills; spec 11.1 "제약해제결전 skills and
-- 종합전술시험 rules"), game text: none while game_text_hidden scope 'boss_skills' is on, and the
-- operations doc clears them with one delete. icon is the detail_pictures code (kind 'boss_skill').
create table multi_floor_raid_skills (
  raid_id     int          not null,
  section     smallint     not null,
  position    smallint     not null,
  name        varchar(100) not null,
  description text         not null,
  kind        varchar(16),
  icon        varchar(100),
  primary key (raid_id, section, position),
  foreign key (raid_id, section) references multi_floor_raid_sections (raid_id, position) on delete cascade
);

-- The 단계 of each drill (TimeAttack[].Level as enemy_level, BattleDuration), step from 1.
create table time_attack_steps (
  time_attack_id int      not null,
  step           smallint not null,
  enemy_level    smallint not null,
  battle_seconds int      not null,
  primary key (time_attack_id, step),
  constraint time_attack_steps_id_check check (time_attack_id > 0),
  constraint time_attack_steps_step_check check (step >= 1),
  constraint time_attack_steps_level_check check (enemy_level >= 1),
  constraint time_attack_steps_seconds_check check (battle_seconds > 0)
);

-- The rules of each 단계 (Rules → TimeAttackRules) without the terrain and armor rules, position from
-- 0. description is game text: null while game_text_hidden scope 'drill_rules' is on; the name and
-- icon stay, as time_attack_rules keeps them for the 미래시.
create table time_attack_step_rules (
  time_attack_id int          not null,
  step           smallint     not null,
  position       smallint     not null,
  name           varchar(100) not null,
  icon           varchar(100) not null,
  description    text,
  primary key (time_attack_id, step, position),
  foreign key (time_attack_id, step) references time_attack_steps (time_attack_id, step) on delete cascade
);

-- The new scope. The list keeps every earlier scope (V82).
alter table operation_flags drop constraint operation_flags_scope_check;
alter table operation_flags add constraint operation_flags_scope_check check (
  (flag = 'game_text_hidden'
    and scope in ('skills', 'weapon', 'profile', 'equipment', 'gear', 'gifts', 'currencies', 'boss_skills',
      'event_stages', 'enemy_names', 'rewards', 'drill_rules'))
  or (flag <> 'game_text_hidden' and (scope = '' or scope like '%/'))
);
