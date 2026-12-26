-- 이벤트 스토리 stage details (spec 7 "Stage details", 8; event story plan 2026-12-25, 8.4): the entry
-- cost, the rewards, the enemies with their levels and the rerun's own values of each event_stages row
-- (V79), and the items of the random reward groups (spec 11.2 "Random reward groups from SchaleDB").
-- Filled by the base data import from events.min.json, enemies.min.json and groups.min.json. No names
-- and no pictures here: reward names and enemy names live in their own tables, behind their takedowns.

-- EntryCost's one [id, amount] pair; entry_cost_kind 'item' when the ID is an item of items.min.json,
-- else 'currency' (AP is currency 5). All three null when the stage lists none.
alter table event_stages
  add column entry_cost_kind   varchar(16),
  add column entry_cost_id     int,
  add column entry_cost_amount int,
  add constraint event_stages_entry_cost_check check (
    (entry_cost_kind is null and entry_cost_id is null and entry_cost_amount is null)
      or (entry_cost_kind in ('item', 'currency') and entry_cost_id > 0 and entry_cost_amount > 0));

-- A stage whose rerun differs (VersionData.Rerun): the rerun's values with its overrides applied, so
-- every column is the rerun's own. No row: the rerun is the same as the first run.
create table event_stage_reruns (
  stage_id          int           primary key references event_stages (stage_id) on delete cascade,
  level             int           not null,
  terrain           varchar(16)   not null,
  armor_types       varchar(16)[] not null,
  other_armor       varchar(16)[] not null,
  star_condition    int[],
  challenge_seconds int,
  challenge_turns   int,
  entry_cost_kind   varchar(16),
  entry_cost_id     int,
  entry_cost_amount int,
  constraint event_stage_reruns_terrain_check check (terrain in ('street', 'outdoor', 'indoor')),
  constraint event_stage_reruns_entry_cost_check check (
    (entry_cost_kind is null and entry_cost_id is null and entry_cost_amount is null)
      or (entry_cost_kind in ('item', 'currency') and entry_cost_id > 0 and entry_cost_amount > 0))
);

-- Rewards: run_type 'first' (with the Global server's ServerData.Global.Rewards applied) and, for a
-- stage with an event_stage_reruns row, 'rerun'; position the index in SchaleDB's list. kind is the
-- SchaleDB reward Type in lower case, 'group' for a GachaGroup (its items: reward_group_items).
-- amount_min and amount_max: a ranged amount; chance_bp: Chance per 10,000, null for a sure reward.
-- reward_type: 'default', 'first_clear' (RewardType FirstClear) or 'three_star' (ThreeStar).
create table event_stage_rewards (
  stage_id    int         not null references event_stages (stage_id) on delete cascade,
  run_type    varchar(16) not null,
  position    smallint    not null,
  kind        varchar(16) not null,
  item_id     int         not null,
  amount      int         not null,
  amount_min  int,
  amount_max  int,
  chance_bp   int,
  reward_type varchar(16) not null,
  primary key (stage_id, run_type, position),
  constraint event_stage_rewards_run_type_check check (run_type in ('first', 'rerun')),
  constraint event_stage_rewards_kind_check check (
    kind in ('item', 'equipment', 'currency', 'furniture', 'character', 'group')),
  constraint event_stage_rewards_reward_type_check check (reward_type in ('default', 'first_clear', 'three_star')),
  constraint event_stage_rewards_values_check check (
    item_id > 0 and amount >= 0 and chance_bp between 1 and 10000)
);

-- Enemies: Formations[formation].EnemyList[position], per run as for the rewards. level is the
-- formation's level for the enemy's Rank (LevelMinion, LevelElite, …), LevelMinion when the formation
-- has none for it. No foreign key to enemy_stats, which each run replaces.
create table event_stage_enemies (
  stage_id  int         not null references event_stages (stage_id) on delete cascade,
  run_type  varchar(16) not null,
  formation smallint    not null,
  position  smallint    not null,
  enemy_id  int         not null,
  level     int         not null,
  primary key (stage_id, run_type, formation, position),
  constraint event_stage_enemies_run_type_check check (run_type in ('first', 'rerun'))
);

-- The items of the groups an event stage lists, from groups.min.json (ItemsGlobal when present, else
-- Items); position the index there. chance_bp: Chance per 10,000; null in a Recursive group, whose
-- chances SchaleDB gives as 0 (meaning not known). Each run with a readable file replaces the rows.
create table reward_group_items (
  group_id   int         not null,
  position   smallint    not null,
  kind       varchar(16) not null,
  item_id    int         not null,
  chance_bp  int,
  amount_min int         not null,
  amount_max int         not null,
  primary key (group_id, position),
  constraint reward_group_items_kind_check check (kind in ('item', 'equipment', 'currency', 'furniture')),
  constraint reward_group_items_values_check check (
    item_id > 0 and amount_min >= 0 and amount_max >= amount_min and chance_bp between 0 and 10000)
);

-- The enemy's types beside its stats (V76), for the event stages' enemies as well as the raids': codes
-- as in the API (attack: BossAttackType, armour: EventStageArmor, size: small, medium, large); null
-- when SchaleDB has none or one we have no code for.
alter table enemy_stats
  add column attack_type varchar(16),
  add column armor_type  varchar(16),
  add column size        varchar(16);

-- jOOQ's parser reads `level` as its LEVEL keyword (V79): the checks add no column.
/* [jooq ignore start] */
alter table event_stage_enemies add constraint event_stage_enemies_level_check check (level > 0);
alter table event_stage_reruns add constraint event_stage_reruns_level_check check (level > 0);
/* [jooq ignore stop] */
