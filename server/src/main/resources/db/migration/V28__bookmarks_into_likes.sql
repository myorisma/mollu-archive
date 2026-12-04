-- Bookmarks are merged into likes (spec 6.2 `tactic_likes`, 14 item 74): one like both counts and
-- keeps the tactic in the member's liked list. Every bookmark becomes a like first, with its own
-- time; a tactic the member already liked keeps its like as it is. The like counts rise by the
-- bookmark-only rows, which was accepted.
-- - The ignore comments: jOOQ generates code from these files and its parser does not read this
--   statement. It changes no table, so the generated code loses nothing.
/* [jooq ignore start] */
insert into tactic_likes (user_id, tactic_id, created_at)
select user_id, tactic_id, created_at
from tactic_bookmarks
on conflict (user_id, tactic_id) do nothing;
/* [jooq ignore stop] */

-- Its indexes go with it.
drop table tactic_bookmarks;
