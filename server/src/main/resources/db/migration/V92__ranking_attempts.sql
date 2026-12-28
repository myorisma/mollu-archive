-- The ranking import's memory of each raid in the manifest (japan ranking stats plan 4): what the last
-- try came to, so that a failed raid is not fetched every day, and when a new raid is asked for once
-- more. One row per raid of the manifest, keyed as the manifest names it: its kind and its Japanese
-- start date. A stored raid also has its ranking_raids row; a raid that never matched has none.

create table ranking_raid_attempts (
  content           varchar(16)  not null,
  start_date        date         not null,
  manifest_entry    jsonb        not null,   -- the entry of the last try: a changed entry is tried again
  outcome           varchar(20)  not null,
  reason            varchar(300),           -- why, when not stored
  unknown_students  int[],                  -- the ids our student table lacked (outcome unknown_students)
  new_to_manifest   boolean      not null,   -- started within 21 days of its first try: asked for once more 7 days after it is stored
  reasked_at        timestamptz,            -- when its files were asked for once more (7 days on)
  attempted_at      timestamptz  not null,
  primary key (content, start_date),
  constraint ranking_raid_attempts_content_check check (content in ('total_assault', 'grand_assault')),
  constraint ranking_raid_attempts_outcome_check
    check (outcome in ('stored', 'no_match', 'unknown_students', 'refused'))
);
