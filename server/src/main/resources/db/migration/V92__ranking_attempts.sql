-- The ranking import's memory of each raid in the manifest (japan ranking stats plan 4): what the last
-- try came to, so that a failed raid is not fetched every day, and when a new raid is asked for once
-- more. One row per raid of the manifest, keyed as the manifest names it: its kind and its Japanese
-- start date. A stored raid also has its ranking_raids row; a raid that never matched has none.
--
-- Failures on our side (a file past its 5 minutes while it comes in, a DuckDB time or memory limit,
-- an encoding we do not know) are counted with the entry they count for, apart from the last
-- outcome: the count is written before the work, as a process that runs out of memory writes nothing
-- after. A raid with a count of 1 or 2 is tried again every night; the third failure makes it
-- refused. A raid whose only try so far failed on our side has no outcome yet.

create table ranking_raid_attempts (
  content           varchar(16)  not null,
  start_date        date         not null,
  manifest_entry    jsonb        not null,   -- the entry of the last finished try: a changed entry is tried again
  outcome           varchar(20),            -- null: no try has finished yet
  reason            varchar(300),           -- why, when not stored
  unknown_students  int[],                  -- the ids our student table lacked (outcome unknown_students)
  new_to_manifest   boolean      not null,   -- started within 21 days of its first try: asked for once more 7 days after it is stored
  reasked_at        timestamptz,            -- when its files were asked for once more (7 days on)
  attempted_at      timestamptz  not null,   -- of the last finished try (of the first one while none has finished)
  failing_entry     jsonb,                  -- the entry the count below is for; another entry starts it at 0
  failures          int          not null default 0, -- failures on our side in a row with failing_entry
  failure_reason    varchar(300),           -- the last of them; "the run ended" until a reason is known
  primary key (content, start_date),
  constraint ranking_raid_attempts_content_check check (content in ('total_assault', 'grand_assault')),
  constraint ranking_raid_attempts_outcome_check
    check (outcome in ('stored', 'no_match', 'unknown_students', 'refused')),
  constraint ranking_raid_attempts_failures_check check (failures >= 0)
);
