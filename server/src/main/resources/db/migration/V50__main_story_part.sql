-- A main story entry gains its 부, `part`, a required integer from 1 (spec 6.2 v1.219). The rows stored
-- before it get 1; the stored 2부 chapters are then re-entered from their notices with the new fields
-- (a re-entry replaces the notice's entries). The other new fields are optional and need nothing,
-- except `pictureKey` for the one label the removed main-story-art.json mapped, so its rows keep
-- their picture until they are re-entered.
-- jOOQ generates its classes from these files and cannot parse a data update; it changes no table.
/* [jooq ignore start] */
update schedule_entries
set details = jsonb_set(details, '{part}', '1')
where kind = 'main_story' and not details ? 'part';

update schedule_entries
set details = jsonb_set(details, '{pictureKey}', '"stories/main-volume/vol-4"')
where kind = 'main_story' and details ->> 'volume' = 'Vol.4 카르바노그의 토끼 편' and not details ? 'pictureKey';
/* [jooq ignore stop] */
