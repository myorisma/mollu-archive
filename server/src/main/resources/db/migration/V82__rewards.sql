-- Rewards (spec 4.1 "점수 보상", "Reward pictures and 순위 보상"; 11.1 "Exception: 점수 보상 item names",
-- "Exception: reward item pictures"): the reward item names, each season's score tiers and each
-- boss's trophies, written by the base data import. The rank rewards are a resource file
-- (base-data/rank-rewards.json), not a table. Not raid-only: any reward of SchaleDB's
-- (kind, id) shape takes its name from reward_items and its picture from detail_pictures.

-- reward_items: the Korean Name of every item, equipment and currency of items.min.json,
-- equipment.min.json and currency.min.json, by SchaleDB's reward kind in lower case and id. A kind
-- whose file could not be read keeps its rows. Empty while game_text_hidden 'rewards' is on: the
-- import deletes every row and writes none, and the API gives null names.
create table reward_items (
  kind       varchar(16)  not null,
  item_id    int          not null,
  name       varchar(100) not null,
  primary key (kind, item_id),
  constraint reward_items_kind_check check (kind in ('item', 'equipment', 'currency', 'furniture')),
  constraint reward_items_item_id_check check (item_id > 0)
);

-- season_score_rewards: raids.min.json RewardSets (총력전) or EliminateRewardSets (대결전) at the
-- season's RewardSet, cut to its RewardSetMax. tier is the tier's index (lowest score first),
-- position the reward's index in it. No foreign key from (kind, item_id) to reward_items: a name may
-- be missing or taken down.
create table season_score_rewards (
  season_id bigint      not null references seasons (id) on delete cascade,
  tier      smallint    not null,
  position  smallint    not null,
  score     bigint      not null,
  kind      varchar(16) not null,
  item_id   int         not null,
  amount    int         not null,
  primary key (season_id, tier, position),
  constraint season_score_rewards_tier_check check (tier >= 0 and position >= 0),
  constraint season_score_rewards_score_check check (score > 0),
  constraint season_score_rewards_kind_check check (kind in ('item', 'equipment', 'currency', 'furniture')),
  constraint season_score_rewards_item_check check (item_id > 0 and amount > 0)
);

-- boss_trophies: the furniture id of each boss's trophy per terrain and grade, matched in
-- furniture.min.json by its Name (spec 11.2 "Trophy names from SchaleDB"; the name is not kept). Its
-- picture is detail_pictures 'reward_furniture' with the id as code.
create table boss_trophies (
  boss_key     varchar(32) not null references bosses (key) on delete cascade,
  terrain      varchar(16) not null,
  grade        varchar(16) not null,
  furniture_id int         not null,
  primary key (boss_key, terrain, grade),
  constraint boss_trophies_terrain_check check (terrain in ('street', 'outdoor', 'indoor')),
  constraint boss_trophies_grade_check check (grade in ('platinum', 'gold', 'silver', 'bronze')),
  constraint boss_trophies_furniture_id_check check (furniture_id > 0)
);

-- The reward pictures go in detail_pictures, uploaded and filled as the student detail's: the
-- reward kinds by SchaleDB id under items/reward/<kind>/, and the rank grade pictures by grade under
-- ui/raid-grade/ (spec 11.1).
alter table detail_pictures drop constraint detail_pictures_kind_check;
alter table detail_pictures add constraint detail_pictures_kind_check check (
  kind in ('school', 'weapon', 'skill', 'equipment', 'gear', 'gift', 'reward_item', 'reward_equipment',
    'reward_currency', 'reward_furniture', 'raid_grade')
);

alter table detail_pictures drop constraint detail_pictures_key_check;
alter table detail_pictures add constraint detail_pictures_key_check check (
  storage_key is null
  or (kind = 'school' and storage_key like 'ui/school/%')
  or (kind = 'weapon' and storage_key like 'students/weapon/%')
  or (kind = 'skill' and storage_key like 'students/skill-icon/%')
  or (kind = 'equipment' and storage_key like 'items/equipment/%')
  or (kind = 'gear' and storage_key like 'items/gear/%')
  or (kind = 'gift' and storage_key like 'items/gift/%')
  or (kind = 'reward_item' and storage_key like 'items/reward/item/%')
  or (kind = 'reward_equipment' and storage_key like 'items/reward/equipment/%')
  or (kind = 'reward_currency' and storage_key like 'items/reward/currency/%')
  or (kind = 'reward_furniture' and storage_key like 'items/reward/furniture/%')
  or (kind = 'raid_grade' and storage_key like 'ui/raid-grade/%')
);

-- The takedown scope of the reward item names (spec 11.1 "Exception: 점수 보상 item names"). The list
-- keeps every earlier scope, enemy_names (V81) included.
alter table operation_flags drop constraint operation_flags_scope_check;
alter table operation_flags add constraint operation_flags_scope_check check (
  (flag = 'game_text_hidden'
    and scope in ('skills', 'weapon', 'profile', 'equipment', 'gear', 'gifts', 'currencies', 'boss_skills',
      'event_stages', 'enemy_names', 'rewards'))
  or (flag <> 'game_text_hidden' and (scope = '' or scope like '%/'))
);
