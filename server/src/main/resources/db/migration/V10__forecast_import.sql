-- Future schedule (plan docs/plans/2026-11-29-future-schedule.md, sections 3.2 and 3.3; spec
-- 6.2 "미래시"): all four tables. The base data import fills the event schedule and the daily
-- record of what is open now. The confirmed schedule (schedule_entries) and the Japan base dates
-- (forecast_baselines) are made here because the forecast reader uses them; their input check and
-- the admin API and screen come later.

-- One run of one SchaleDB event (events.min.json): the original, the rerun or the permanent
-- opening. A region the run has not reached has neither start nor end. Rows that leave the source
-- are kept.
create table game_events (
  event_id         int          not null,  -- SchaleDB event ID
  run_type         varchar(16)  not null,
  jp_starts_at     timestamptz,
  jp_ends_at       timestamptz,
  global_starts_at timestamptz,
  global_ends_at   timestamptz,
  name             varchar(100),           -- localization EventName (Korean, spec 11.1); null => show the number
  created_at       timestamptz  not null,
  updated_at       timestamptz  not null,
  primary key (event_id, run_type),
  constraint game_events_run_type_check check (run_type in ('first', 'rerun', 'permanent')),
  constraint game_events_jp_period_check check (
    (jp_starts_at is null and jp_ends_at is null) or jp_starts_at < jp_ends_at),
  constraint game_events_global_period_check check (
    (global_starts_at is null and global_ends_at is null) or global_starts_at < global_ends_at),
  constraint game_events_region_check check (jp_starts_at is not null or global_starts_at is not null)
);

-- What SchaleDB showed as open now (config.min.json, per region): pickups, time attacks and multi
-- floor raids, recorded by every import and never deleted (plan 3.3, 4.2). An entry already
-- recorded with the same region, kind, source ID and start is left as it is.
-- - kind has no check constraint: its spelling lives in one app enum (ScheduleKind), so a new kind
--   needs no migration (plan 3.2). Rows of a kind the app does not know are skipped with a WARN.
-- - details is read and written only through the strict mapper (ScheduleJson).
create table schedule_observations (
  id          bigint       generated always as identity primary key,
  region      varchar(16)  not null,
  kind        varchar(32)  not null,
  source_id   varchar(100) not null,  -- time attack or raid ID; a pickup's student IDs, ascending, joined by '-'
  starts_at   timestamptz  not null,
  ends_at     timestamptz  not null,
  details     jsonb        not null,
  observed_at timestamptz  not null,  -- the run that first saw it
  constraint schedule_observations_key unique (region, kind, source_id, starts_at),
  constraint schedule_observations_region_check check (region in ('jp', 'global')),
  constraint schedule_observations_period_check check (starts_at < ends_at)
);
-- Read by period (plan 3.2).
create index schedule_observations_starts_at_idx on schedule_observations (starts_at);

-- The confirmed Korean schedule (region kr) and the Japanese schedule copied from official
-- Japanese notices (region jp), entered by hand from a checked draft (plan 3.3, 4.4). The table is
-- made here because the forecast reader uses it; the draft check and the admin API and screen
-- come later. All
-- entries of one notice URL are replaced together. Notice texts and images are not stored.
-- - kind has no check constraint, as above. Rows of a kind the app does not know are skipped with
--   an ERROR (a confirmed entry must not vanish quietly, plan 3.2).
-- - ends_at is null for an entry without an end (a main story chapter).
create table schedule_entries (
  id                bigint        generated always as identity primary key,
  source_url        varchar(500)  not null,  -- the official notice
  notice_date       date          not null,
  region            varchar(16)   not null,
  kind              varchar(32)   not null,
  starts_at         timestamptz   not null,
  ends_at           timestamptz,
  after_maintenance boolean       not null,  -- starts when the maintenance ends, not at a set time
  details           jsonb         not null,
  created_at        timestamptz   not null,
  constraint schedule_entries_region_check check (region in ('kr', 'jp')),
  constraint schedule_entries_source_url_check check (source_url like 'https://%'),
  constraint schedule_entries_period_check check (ends_at is null or starts_at < ends_at)
);
-- Read by period, and replaced by notice.
create index schedule_entries_starts_at_idx on schedule_entries (starts_at);
create index schedule_entries_source_url_idx on schedule_entries (source_url);

-- The Japan base date of each kind forecast from the record (plan 4.1, 5): the first day of the
-- record to backfill from. No row, or a null date, means the first day of the record. Set by an
-- admin. kind uses the same app enum, without a check constraint.
create table forecast_baselines (
  kind             varchar(32)  primary key,
  jp_backfill_from date,
  updated_at       timestamptz  not null
);
