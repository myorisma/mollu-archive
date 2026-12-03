-- Tactic document v2 and the 2026-12-03 tactic info changes (spec 6.2, 6.3, 6.5).
--
-- 1. The starting HP. `startHp` was one value with a unit, `{ value, unit }`; it is now two
--    optional numbers, `{ bars, man }` (spec 6.3). `{ value: v, unit: "bar" }` becomes
--    `{ bars: v }` and `{ value: v, unit: "man" }` becomes `{ man: v }`. The document's
--    `schemaVersion` and `document_schema_version` become 2, and the server reads only 2.
-- 2. The drafts. The screen's draft envelope `{ "v": 1, "tactic": ... }` becomes `v: 2` by the same
--    rule. A draft is not fully filled in, so the rule covers partial shapes: a missing `startHp`
--    stays missing; one without a number `value`, or with a missing or unknown `unit`, is dropped.
--    A `schemaVersion` inside the draft's document becomes 2 as well, so that a save of the draft
--    sends the version the server reads. Nothing else in the draft changes.
-- 3. 원작자 (`original_author`) is deleted with its data (spec 4.1).
-- 4. Score and clear time become free text such as "4006+" (spec 6.5, at most 30 characters, a
--    limit kept in TacticLimits like the other text). A stored score keeps its digits ("4006"); a
--    stored clear time in milliseconds becomes the text the read screen showed for it, mm:ss.SSS
--    with two or more minute digits ("03:05.250"). No index or list filter used either column.
--
-- Rows change only where the version is 1, so running the statements again changes nothing: a
-- version 2 document or draft is left as it is. Revision and updated_at stay: nobody edited them.
-- The ignore comments: jOOQ generates code from these files and its parser does not read the data
-- statements. They change no table, so the generated code loses nothing.

-- The check allows version 2 only once the documents say 2.
alter table tactics drop constraint tactics_schema_version_check;

/* [jooq ignore start] */
-- The rule for one party: a party that is not an object or has no `startHp` stays as it is.
create function pg_temp.mollu_v2_party(party jsonb) returns jsonb
  language sql immutable as $$
    select case
      when jsonb_typeof(party) <> 'object' or not (party ? 'startHp') then party
      when jsonb_typeof(party -> 'startHp') = 'object'
           and jsonb_typeof(party -> 'startHp' -> 'value') = 'number'
           and party -> 'startHp' -> 'unit' = '"bar"'::jsonb
        then jsonb_set(party, '{startHp}', jsonb_build_object('bars', party -> 'startHp' -> 'value'))
      when jsonb_typeof(party -> 'startHp') = 'object'
           and jsonb_typeof(party -> 'startHp' -> 'value') = 'number'
           and party -> 'startHp' -> 'unit' = '"man"'::jsonb
        then jsonb_set(party, '{startHp}', jsonb_build_object('man', party -> 'startHp' -> 'value'))
      else party - 'startHp'
    end
  $$;

-- The rule for a document (or a draft's document): its parties in order, and `schemaVersion` 2
-- when it has one. Not an object, or no list of parties: only the version is set.
create function pg_temp.mollu_v2_document(document jsonb) returns jsonb
  language sql immutable as $$
    select case
      when jsonb_typeof(document) <> 'object' then document
      else (
        select case when d ? 'schemaVersion' then jsonb_set(d, '{schemaVersion}', '2'::jsonb) else d end
        from (
          select case
            when jsonb_typeof(document -> 'parties') = 'array' then jsonb_set(
              document,
              '{parties}',
              (
                select coalesce(jsonb_agg(pg_temp.mollu_v2_party(p.party) order by p.ord), '[]'::jsonb)
                from jsonb_array_elements(document -> 'parties') with ordinality as p (party, ord)
              )
            )
            else document
          end as d
        ) as moved
      )
    end
  $$;

update tactics
set document = pg_temp.mollu_v2_document(document),
    document_schema_version = 2
where document_schema_version = 1;

-- Only drafts whose envelope says version 1. Their `tactic.document`, when there is one, follows
-- the document rule; the envelope gets `v: 2` either way.
update tactics
set draft = jsonb_set(
  case
    when jsonb_typeof(draft -> 'tactic') = 'object' and jsonb_typeof(draft -> 'tactic' -> 'document') = 'object'
      then jsonb_set(draft, '{tactic,document}', pg_temp.mollu_v2_document(draft -> 'tactic' -> 'document'))
    else draft
  end,
  '{v}',
  '2'::jsonb
)
where draft is not null and draft -> 'v' = '1'::jsonb;

drop function pg_temp.mollu_v2_document(jsonb);
drop function pg_temp.mollu_v2_party(jsonb);
/* [jooq ignore stop] */

alter table tactics add constraint tactics_schema_version_check check (document_schema_version = 2);

alter table tactics drop column original_author;

-- A new text column, filled and renamed: jOOQ's parser does not read "alter column ... using".
alter table tactics drop constraint tactics_score_check;
alter table tactics drop constraint tactics_clear_time_check;
alter table tactics add column score_text text;
alter table tactics add column clear_time text;
/* [jooq ignore start] */
update tactics
set score_text = score::text
where score is not null;

update tactics
set clear_time =
  -- Not lpad for the minutes: it would cut 100 minutes down to two digits.
  case when clear_time_ms < 600000 then '0' else '' end || (clear_time_ms / 60000)::text || ':' ||
  lpad(((clear_time_ms % 60000) / 1000)::text, 2, '0') || '.' ||
  lpad((clear_time_ms % 1000)::text, 3, '0')
where clear_time_ms is not null;
/* [jooq ignore stop] */
alter table tactics drop column score;
alter table tactics drop column clear_time_ms;
alter table tactics rename column score_text to score;
