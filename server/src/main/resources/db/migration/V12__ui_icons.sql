-- Step 11d: the terrain and type icons and the class lettering (spec 6.2 `ui_icons`, 10 step
-- 11d). One row per picture; the rows are fixed here and joined to no other table.
--
-- kind 'terrain' and 'type' are copied from SchaleDB by copy-student-icons (UiIconCopier), from
-- source_url, into ui/terrain/ and ui/type/. kind 'class' is the striker and special lettering
-- (spec 11.1): a person uploads the two files from a local folder (class-images), then
-- fill-class-images finds them in the store and writes the key, with 'upload' as source_url and
-- copied_from.
--
-- storage_key: the asset store key, null until copied. source_url: where the picture comes from (an
-- admin may empty it to stop the copy of one icon). copied_from: the source the current key came
-- from. taken_down: this one picture was taken down (spec 11.2); GET /icons then sends no address and
-- no command writes the row. The takedown flag of operation_flags covers a whole prefix as well.
create table ui_icons (
  kind         varchar(16)  not null,
  code         varchar(16)  not null,
  storage_key  varchar(200),
  source_url   varchar(500),
  copied_from  varchar(500),
  taken_down   boolean      not null default false,
  constraint ui_icons_pkey primary key (kind, code),
  constraint ui_icons_code_check check (
    (kind = 'terrain' and code in ('street', 'outdoor', 'indoor'))
    or (kind = 'type' and code in ('attack', 'defense'))
    or (kind = 'class' and code in ('striker', 'special'))
  ),
  constraint ui_icons_storage_key_check check (storage_key is null or storage_key like 'ui/%')
);

-- The SchaleDB addresses of spec 12 "SchaleDB 의존". The class rows have no source until the fill.
insert into ui_icons (kind, code, source_url) values
  ('terrain', 'street', 'https://schaledb.com/images/ui/Terrain_Street.png'),
  ('terrain', 'outdoor', 'https://schaledb.com/images/ui/Terrain_Outdoor.png'),
  ('terrain', 'indoor', 'https://schaledb.com/images/ui/Terrain_Indoor.png'),
  ('type', 'attack', 'https://schaledb.com/images/ui/Type_Attack.png'),
  ('type', 'defense', 'https://schaledb.com/images/ui/Type_Defense.png'),
  ('class', 'striker', null),
  ('class', 'special', null);
