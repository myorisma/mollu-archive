-- Step 9, the members' potential levels (plan docs/plans/2026-11-28-step9-editor-finish.md,
-- section 3.2, decision 4; spec 6.3).
--
-- A member's `spec.stats` (HP, attack and crit numbers) became `spec.potential` (the potential
-- levels of max HP, attack and healing). The meaning changed, so the old values are not moved:
-- `stats` is removed. The strict mapper refuses unknown items (spec 6.5-10), so a document still
-- holding `stats` would no longer read.
--
-- - Only tactics.document holds a typed document. tactics.draft is the screen's and never typed;
--   the screen drops `stats` when it reads a draft (plan 4.4). No other table holds a document.
-- - `#-` needs the array positions, so the parties and their members are taken apart in order
--   (WITH ORDINALITY) and put back in the same order (jsonb_agg ... ORDER BY).
-- - Only the rows holding a `stats` change. Nobody edited them, so revision and updated_at stay.
-- - The schema version stays 1: no document written by a person is in production yet.
-- - The ignore comments: jOOQ generates code from these files and its parser does not read this
--   statement. It changes no table, so the generated code loses nothing.
/* [jooq ignore start] */
update tactics t
set document = jsonb_set(
  t.document,
  '{parties}',
  (
    select coalesce(jsonb_agg(
             case
               when jsonb_typeof(p.party -> 'members') = 'array' then jsonb_set(
                 p.party,
                 '{members}',
                 (
                   select coalesce(jsonb_agg(
                            case
                              when jsonb_typeof(m.member -> 'spec') = 'object'
                                then jsonb_set(m.member, '{spec}', (m.member -> 'spec') - 'stats')
                              else m.member
                            end
                            order by m.ord), '[]'::jsonb)
                   from jsonb_array_elements(p.party -> 'members') with ordinality as m (member, ord)
                 )
               )
               else p.party
             end
             order by p.ord), '[]'::jsonb)
    from jsonb_array_elements(t.document -> 'parties') with ordinality as p (party, ord)
  )
)
where t.document @? '$.parties[*].members[*].spec.stats';
/* [jooq ignore stop] */
