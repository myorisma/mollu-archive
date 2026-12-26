-- The event stage enemy pictures (spec 11.1 "Exception: enemy pictures", 11.2 "The Icon name";
-- design standard 90.9).

-- icon: SchaleDB's Icon in lower case, the code of the enemy's detail_pictures row (kind 'enemy');
-- null when absent or before the next import.
alter table enemy_stats add column icon varchar(100);

-- The enemy pictures go in detail_pictures, filled as the other kinds, under enemies/icon/. The
-- lists keep every earlier kind (V84).
alter table detail_pictures drop constraint detail_pictures_kind_check;
alter table detail_pictures add constraint detail_pictures_kind_check check (
  kind in ('school', 'weapon', 'skill', 'equipment', 'gear', 'gift', 'reward_item', 'reward_equipment',
    'reward_currency', 'reward_furniture', 'raid_grade', 'boss_skill', 'enemy')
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
  or (kind = 'boss_skill' and storage_key like 'bosses/skill-icon/%')
  or (kind = 'enemy' and storage_key like 'enemies/icon/%')
);
