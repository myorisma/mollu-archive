-- Step 11c, the server tag goes and the seasons merge (spec v1.25; 5 "시즌", 6.2 `seasons` and
-- `tactics`, 6.5-6).

-- The server tag goes with its check. On 2026-11-30 production has no tactics, so no value is lost.
alter table tactics drop constraint tactics_server_tag_check;
alter table tactics drop column server_tag;

-- A global season points at the Japanese season it is the same as. The base data import fills it
-- (BaseDataImportRun, SeasonPairing); the merged season is then represented by the Japanese row,
-- and a global row without a partner represents itself. That the partner is a Japanese row of the
-- same content, boss and terrain is checked by the import: a check constraint cannot see the other
-- row.
alter table seasons add column jp_season_id bigint references seasons (id);
alter table seasons add constraint seasons_jp_season_key unique (jp_season_id);
alter table seasons add constraint seasons_jp_season_region_check
  check (jp_season_id is null or region = 'global');
alter table seasons add constraint seasons_jp_season_self_check check (jp_season_id <> id);
