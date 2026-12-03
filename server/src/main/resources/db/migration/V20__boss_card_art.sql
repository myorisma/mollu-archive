-- The My tactics card's boss pictures (spec 6.2 `bosses`, 7 `GET /me/tactics`, 11.1 "My tactics card
-- boss pictures"). Like the banners (V14): a person uploads the pictures from a local folder
-- (boss-art insane|lobby-bg), then fill-boss-insane and fill-boss-lobby-bg find them in the store
-- and write these columns. The import never writes the keys.
--
-- insane_key: the Insane illustration, `bosses/banner-insane/{key}-{first 12 hex digits of
-- SHA-256}.png`, null until filled (the card then uses the banner). insane_source_url and
-- insane_copied_from: 'upload' once filled. insane_taken_down: this boss's Insane illustration was
-- taken down (spec 11.2); the API then sends the banner instead and the fill never writes the row.
--
-- banner_face_x/y and insane_face_x/y: the face point of the banner and of the Insane illustration,
-- in percent of the picture's width and height. Written by the import from the curation file
-- base-data/boss-art.json; null without an entry (the API then sends 50, 50).
alter table bosses
  add column insane_key         varchar(200),
  add column insane_source_url  varchar(500),
  add column insane_copied_from varchar(500),
  add column insane_taken_down  boolean not null default false,
  add column banner_face_x      smallint,
  add column banner_face_y      smallint,
  add column insane_face_x      smallint,
  add column insane_face_y      smallint,
  add constraint bosses_insane_key_check check (insane_key is null or insane_key like 'bosses/banner-insane/%'),
  add constraint bosses_banner_face_check check (
    (banner_face_x is null) = (banner_face_y is null)
    and (banner_face_x is null or (banner_face_x between 0 and 100 and banner_face_y between 0 and 100))
  ),
  add constraint bosses_insane_face_check check (
    (insane_face_x is null) = (insane_face_y is null)
    and (insane_face_x is null or (insane_face_x between 0 and 100 and insane_face_y between 0 and 100))
  );

-- The boss's lobby background for one terrain: one row per boss and terrain, made by
-- fill-boss-lobby-bg. storage_key: `bosses/lobby-bg/{boss key}/{terrain}-{first 12 hex digits of
-- SHA-256}.png`; null only on a row made to take a picture down before it was filled. source_url and
-- copied_from: 'upload'. taken_down: as insane_taken_down.
create table boss_lobby_backgrounds (
  boss_key    varchar(32)  not null references bosses (key),
  terrain     varchar(16)  not null,
  storage_key varchar(200),
  source_url  varchar(500),
  copied_from varchar(500),
  taken_down  boolean      not null default false,
  primary key (boss_key, terrain),
  constraint boss_lobby_backgrounds_terrain_check check (terrain in ('street', 'outdoor', 'indoor')),
  constraint boss_lobby_backgrounds_key_check check (
    storage_key is null or storage_key like 'bosses/lobby-bg/' || boss_key || '/' || terrain || '-%'
  )
);
