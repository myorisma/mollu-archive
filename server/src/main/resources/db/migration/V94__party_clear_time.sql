-- Clear time per party (spec 6.3, release B): the tactic's clear time moves into the last party of
-- its stored document, the only one when there is one, unless that party has one already. A tactic
-- with no party keeps it only in the column, which a later release drops; a blank one moves
-- nowhere, as an emptied field has no key. The column stays, unread. Drafts are left as they are:
-- the screen moves their clear time when it reads them. Run again, it changes nothing.
/* [jooq ignore start] */
update tactics
set document = jsonb_set(
  document,
  array['parties', (jsonb_array_length(document -> 'parties') - 1)::text, 'clearTime'],
  to_jsonb(clear_time)
)
where btrim(clear_time) <> ''
  and jsonb_array_length(document -> 'parties') > 0
  and document -> 'parties' -> -1 ->> 'clearTime' is null;
/* [jooq ignore stop] */
