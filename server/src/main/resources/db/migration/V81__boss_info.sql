-- 보스 정보 (boss info plan 2026-12-26, sections 4 to 7; spec 4.1, 8, 11.1 and 11.2): the other
-- stats, 그로기 and name of each raid enemy, the terrain of enemies that are alternatives by terrain,
-- the typed HP bar counts, each boss skill's kind and its text per difficulty. Filled by the next
-- base data import.

-- From enemies.min.json, with the enemy's Global override applied. All null until the import has
-- written the row's other stats (the row is then from before V81). The rates and the damage taken
-- are per 10,000 and the 그로기 time in milliseconds, as the file gives them.
-- name: the enemy's Korean name, game text (spec 11.1 "Exception: enemy names"); none while
-- game_text_hidden scope 'enemy_names' is on.
alter table enemy_stats
  add column name                        varchar(100),
  add column heal_power_lv1              bigint,
  add column heal_power_lv100            bigint,
  add column defense_penetration_lv1     bigint,
  add column defense_penetration_lv100   bigint,
  add column accuracy                    bigint,
  add column dodge                       bigint,
  add column critical                    bigint,
  add column critical_resist             bigint,
  add column critical_damage_rate        bigint,
  add column critical_damage_resist_rate bigint,
  add column stability                   bigint,
  add column attack_range                bigint,
  add column damaged_ratio               bigint,
  add column oppression_power            bigint,
  add column oppression_resist           bigint,
  add column groggy_gauge                bigint,
  add column groggy_time                 bigint;

-- terrain: the terrain code (street, outdoor, indoor) where one difficulty lists one Boss enemy per
-- terrain of the raid (페로로지라 INSANE); null everywhere else.
alter table raid_enemies add column terrain varchar(16);

-- kind: RaidSkills' SkillType as our code, ex (Ex) or passive (Passive); null when absent, unknown
-- or before the next import.
alter table boss_skills add column kind varchar(16);

-- The skill's text on each difficulty that has it (RaidSkillList[difficulty]), difficulty 0 = Normal.
-- boss_skills.description stays the highest difficulty's. Cleared with the skills (takedown).
create table boss_skill_descriptions (
  boss_key    varchar(32) not null,
  position    int         not null,
  difficulty  smallint    not null,
  description text        not null,
  primary key (boss_key, position, difficulty),
  foreign key (boss_key, position) references boss_skills (boss_key, position) on delete cascade
);

-- 체력 줄 수 (boss info plan 5): the counts typed in from public clear videos, our own table, not
-- from SchaleDB. A typed count wins over the one worked out from the HP, which is not stored.
-- part is the enemy's index in that difficulty's Boss enemies (GET /bosses stats[].enemies[]), so a
-- boss that counts per part has a row per enemy. KAITEN FX Mk.0 LUNATIC has two counts in plan 5
-- (1150, then 600) but we hold one enemy for it, so only part 0 can be shown. source: where the
-- count was read. Typed in by SQL.
create table boss_hp_bars (
  boss_key   varchar(32)  not null references bosses (key) on delete cascade,
  difficulty smallint     not null,
  part       smallint     not null default 0,
  bars       int          not null,
  source     varchar(500) not null,
  primary key (boss_key, difficulty, part),
  constraint boss_hp_bars_values_check check (difficulty between 0 and 7 and part >= 0 and bars > 0)
);

-- The takedown scope of the enemy names (spec 11.1): with the row on, the import writes none,
-- clears the stored ones, and the API gives null.
alter table operation_flags drop constraint operation_flags_scope_check;
alter table operation_flags add constraint operation_flags_scope_check check (
  (flag = 'game_text_hidden'
    and scope in ('skills', 'weapon', 'profile', 'equipment', 'gear', 'gifts', 'currencies', 'boss_skills',
      'event_stages', 'enemy_names'))
  or (flag <> 'game_text_hidden' and (scope = '' or scope like '%/'))
);
