-- Step 11, sharing (plan docs/plans/2026-11-29-step11-share.md; spec 6.2, 6.6): likes, bookmarks,
-- the members' grade in the party summary and the publish time's new rule.

-- Likes and bookmarks (plan 6.3). Both go with their member and with their tactic (spec 6.6).
-- The APIs that write them come in later PRs of step 11.
create table tactic_likes (
  user_id    bigint      not null references users (id) on delete cascade,
  tactic_id  bigint      not null references tactics (id) on delete cascade,
  created_at timestamptz not null,
  primary key (user_id, tactic_id)
);
-- A tactic's likes are counted when read (plan 6.3).
create index tactic_likes_tactic_id_idx on tactic_likes (tactic_id);

create table tactic_bookmarks (
  user_id    bigint      not null references users (id) on delete cascade,
  tactic_id  bigint      not null references tactics (id) on delete cascade,
  created_at timestamptz not null,
  primary key (user_id, tactic_id)
);
-- A member's bookmarks, newest first (plan 6.3).
create index tactic_bookmarks_user_id_created_at_idx on tactic_bookmarks (user_id, created_at desc);
-- Deleting a tactic takes its bookmarks with it.
create index tactic_bookmarks_tactic_id_idx on tactic_bookmarks (tactic_id);

-- published_at is the first time a tactic was public (plan 3.3). A tactic shared by link only has
-- none, so the old rule "set unless private" becomes "set when public". Rows keep their values:
-- the old rule already required one for every row that is not private.
alter table tactics drop constraint tactics_published_check;
alter table tactics add constraint tactics_published_check
  check (visibility <> 'public' or published_at is not null);

-- The members' grade (plan 5): 1 to 5 stars are 1 to 5, the weapon's 1 to 4 stars are 6 to 9.
alter table tactic_party_members add column grade smallint;
alter table tactic_party_members add constraint tactic_party_members_grade_check
  check (grade between 1 and 9);

-- The search by student (plan 5) and the public list (plan 4).
create index tactic_party_members_student_id_tactic_id_idx on tactic_party_members (student_id, tactic_id);
create index tactics_public_list_idx on tactics (published_at desc, id desc)
  where visibility = 'public' and hidden_at is null;

-- The grade of the members already stored, from their tactic's document, by the same rule as
-- PartySummaries (Kotlin): a weapon star that is written decides alone (1 to 4, else empty);
-- without one the star decides (1 to 5, else empty). Specs saved before step 9's ranges may hold
-- any whole number, so the values are compared as numeric and only cast once in range.
-- - party_no is the party's 1-based place in the document, and a slot does not repeat in a party.
-- - The ignore comments: jOOQ generates code from these files and its parser does not read this
--   statement. It changes no table, so the generated code loses nothing.
/* [jooq ignore start] */
update tactic_party_members summary
set grade = stored.grade
from (
  select t.id as tactic_id,
         p.ord::int as party_no,
         m.member ->> 'slot' as slot,
         case
           when m.member -> 'spec' ->> 'weaponStar' is not null then
             case
               when (m.member -> 'spec' ->> 'weaponStar')::numeric in (1, 2, 3, 4)
                 then 5 + (m.member -> 'spec' ->> 'weaponStar')::numeric
             end
           when (m.member -> 'spec' ->> 'star')::numeric in (1, 2, 3, 4, 5)
             then (m.member -> 'spec' ->> 'star')::numeric
         end::smallint as grade
  from tactics t
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(t.document -> 'parties') = 'array' then t.document -> 'parties' else '[]'::jsonb end
  ) with ordinality as p (party, ord)
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(p.party -> 'members') = 'array' then p.party -> 'members' else '[]'::jsonb end
  ) as m (member)
) as stored
where summary.tactic_id = stored.tactic_id
  and summary.party_no = stored.party_no
  and summary.slot = stored.slot
  and stored.grade is not null;
/* [jooq ignore stop] */
