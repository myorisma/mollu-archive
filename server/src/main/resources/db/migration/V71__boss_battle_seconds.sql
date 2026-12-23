-- The battle time limit per difficulty in seconds (spec 6.2, 8; design standard 88.3): SchaleDB
-- `Raid[].BattleDuration`, index 0 = Normal. Empty when the source has none; the next import fills it.
alter table bosses add column battle_seconds int[] not null default '{}';
