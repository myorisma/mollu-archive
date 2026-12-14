-- The main story volume becomes a text label (spec 6.2 v1.187): "Vol.0 총학생회 편", "Ex. 로어추적 편".
-- A stored entry with a number keeps it as the text "Vol.{n}" until it is re-entered from its notice
-- with the full label (a re-entry replaces the notice's entries). Main stories are entered by hand
-- only, so schedule_entries is the one table that holds them.
-- jOOQ generates its classes from these files and cannot parse a data update; it changes no table.
/* [jooq ignore start] */
update schedule_entries
set details = jsonb_set(details, '{volume}', to_jsonb('Vol.' || (details ->> 'volume')))
where kind = 'main_story' and jsonb_typeof(details -> 'volume') = 'number';
/* [jooq ignore stop] */
