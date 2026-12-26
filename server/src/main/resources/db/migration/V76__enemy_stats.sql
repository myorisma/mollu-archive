-- Enemy stats from SchaleDB (spec 11.2 "Enemy stats from SchaleDB"): what the boss stats are
-- computed from, filled by the base data import from enemies.min.json and raids.min.json. Each run
-- replaces all three tables; a run without a usable enemies file keeps them. Nothing reads them yet:
-- the stats stay off the screens until they are verified (spec 4.1). No names, no pictures.

-- enemy_stats: only the enemies a raid lists. SchaleDB's level 1 and level 100 values as they are;
-- stat_level_up_type is its StatLevelUpType, null for the standard growth.
create table enemy_stats (
  enemy_id           int          primary key,
  rank               varchar(16),
  stat_level_up_type varchar(32),
  hp_lv1             bigint       not null,
  hp_lv100           bigint       not null,
  attack_lv1         bigint       not null,
  attack_lv100       bigint       not null,
  defense_lv1        bigint       not null,
  defense_lv100      bigint       not null,
  constraint enemy_stats_values_check check (
    hp_lv1 >= 0 and hp_lv100 >= 0 and attack_lv1 >= 0 and attack_lv100 >= 0
      and defense_lv1 >= 0 and defense_lv100 >= 0)
);

-- raid_enemies: Raid[].EnemyList. raid_id is bosses.external_id, difficulty the list's index
-- (0 = Normal), position the enemy's index in that difficulty's list. No foreign keys, as
-- event_bonus_students: a boss or enemy we do not have keeps its link.
create table raid_enemies (
  raid_id    int      not null,
  difficulty smallint not null,
  position   smallint not null,
  enemy_id   int      not null,
  primary key (raid_id, difficulty, position)
);

-- raid_enemy_extra_stats: Raid[].EnemyExtraStats as SchaleDB gives them, not applied. difficulty_from
-- and difficulty_to are its Difficulty pair (null: every difficulty), label_stacks its LabelStacks.
create table raid_enemy_extra_stats (
  raid_id         int         not null,
  enemy_id        int         not null,
  position        smallint    not null,
  stat            varchar(40) not null,
  amount          bigint      not null,
  difficulty_from smallint,
  difficulty_to   smallint,
  label_stacks    smallint,
  primary key (raid_id, enemy_id, position)
);
