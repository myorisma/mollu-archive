-- 미래시 event pictures (spec 6.2 `event_pictures`, 11.1 "미래시 event pictures"). One picture per
-- SchaleDB event ID and kind serves every run of that event in game_events (the first run and the
-- rerun), so the row is not tied to a run; a rerun's own ID (10000 + the event ID) is mapped to the
-- event ID before the lookup. A person uploads the pictures from a local folder (event-pictures
-- banner|enter), then the fill commands find them in the store and write these rows. The base data
-- import never writes them. The table starts empty.
--
-- kind: 'banner' the in-game event banner, 'enter' the round event picture.
-- storage_key: `events/banner/{event ID}-{first 12 hex digits of SHA-256}.png` or
-- `events/enter/...`; null only on a row made to take a picture down before it was filled.
-- source_url and copied_from: the neutral value 'upload'. taken_down: this event's picture of this
-- kind was taken down (spec 11.2); the API then sends no address and the fill never writes the row.
create table event_pictures (
  event_id    int          not null,
  kind        varchar(16)  not null,
  storage_key varchar(200),
  source_url  varchar(500),
  copied_from varchar(500),
  taken_down  boolean      not null default false,
  created_at  timestamptz  not null,
  updated_at  timestamptz  not null,
  primary key (event_id, kind),
  constraint event_pictures_event_id_check check (event_id > 0 and event_id < 10000),
  constraint event_pictures_kind_check check (kind in ('banner', 'enter')),
  constraint event_pictures_key_check check (
    storage_key is null or storage_key like 'events/' || kind || '/' || event_id || '-%'
  )
);
