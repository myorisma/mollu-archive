-- Base data (spec 6.2). Effective values live in plain columns; `source` holds the last
-- imported facts (normalized, no original game texts); corrections live in base_data_corrections.
-- Rows with origin = 'schaledb': never edit effective columns by hand, the next import recomputes
-- them from source + corrections. Rows with origin = 'manual' are never touched by the import.

create table import_runs (
  id              bigint generated always as identity primary key,
  source          varchar(32) not null,                -- 'schaledb'
  source_version  varchar(32),                         -- SchaleDB config.build
  triggered_by    varchar(16) not null,                -- 'command' (step 3), 'admin' (step 14)
  status          varchar(16) not null,
  started_at      timestamptz not null,
  finished_at     timestamptz,
  added_count     int not null,
  changed_count   int not null,
  unchanged_count int not null,
  missing_count   int not null,
  failed_count    int not null,
  details         jsonb,                               -- per-entity counts, changed keys/fields, failures, warnings (capped)
  error_message   text,
  constraint import_runs_status_check check (status in ('running', 'succeeded', 'failed')),
  constraint import_runs_triggered_by_check check (triggered_by in ('command', 'admin'))
);

create table bosses (
  key                    varchar(32)  primary key,
  external_id            int          unique,          -- SchaleDB Raid.Id; null for manual rows
  origin                 varchar(16)  not null,
  name                   varchar(100) not null,
  supports_total_assault boolean      not null,
  supports_grand_assault boolean      not null,
  armor_type             varchar(16)  not null,
  sub_armor_type         varchar(16),
  max_difficulty_jp      varchar(16),                  -- null = not released in that region
  max_difficulty_global  varchar(16),
  source                 jsonb,
  source_missing_since   timestamptz,
  created_at             timestamptz  not null,
  updated_at             timestamptz  not null,
  constraint bosses_origin_check check (origin in ('schaledb', 'manual')),
  constraint bosses_armor_check check (armor_type in ('light','heavy','special','elastic','composite')),
  constraint bosses_sub_armor_check check (sub_armor_type in ('light','heavy','special','elastic','composite')),
  constraint bosses_max_jp_check check (max_difficulty_jp in ('normal','hard','very_hard','hardcore','extreme','insane','torment','lunatic')),
  constraint bosses_max_global_check check (max_difficulty_global in ('normal','hard','very_hard','hardcore','extreme','insane','torment','lunatic'))
);

create table boss_terrains (
  boss_key varchar(32) not null references bosses (key),
  terrain  varchar(16) not null,
  primary key (boss_key, terrain),
  constraint boss_terrains_terrain_check check (terrain in ('street','outdoor','indoor'))
);

create table students (
  id                   int          primary key,       -- game student ID (spec 6.1)
  origin               varchar(16)  not null,
  name                 varchar(100) not null,
  role                 varchar(16)  not null,
  attack_type          varchar(16)  not null,
  defense_type         varchar(16)  not null,
  tactic_role          varchar(16),
  released_jp          boolean      not null,
  released_global      boolean      not null,
  image_source_url     varchar(500),
  image_key            varchar(200),                   -- written by step 4 only; null => show name
  source               jsonb,
  source_missing_since timestamptz,
  created_at           timestamptz  not null,
  updated_at           timestamptz  not null,
  constraint students_origin_check check (origin in ('schaledb', 'manual')),
  constraint students_role_check check (role in ('striker', 'special')),
  constraint students_attack_check check (attack_type in ('explosion','pierce','mystic','sonic')),
  constraint students_defense_check check (defense_type in ('light','heavy','special','elastic','composite')),
  constraint students_tactic_role_check check (tactic_role in ('dealer','tanker','healer','supporter','vehicle'))
);

create table seasons (
  id                   bigint generated always as identity primary key,
  region               varchar(16) not null,
  content              varchar(16) not null,
  external_id          int,                            -- SchaleDB SeasonId; null for manual rows
  season_display       varchar(16) not null,           -- '94' or 'BETA'; not unique
  boss_key             varchar(32) not null references bosses (key),
  terrain              varchar(16) not null,
  starts_at            timestamptz not null,
  ends_at              timestamptz not null,
  origin               varchar(16) not null,
  source               jsonb,
  source_missing_since timestamptz,
  created_at           timestamptz not null,
  updated_at           timestamptz not null,
  constraint seasons_external_key unique (region, content, external_id),
  constraint seasons_region_check check (region in ('jp', 'global')),
  constraint seasons_content_check check (content in ('total_assault', 'grand_assault')),
  constraint seasons_terrain_check check (terrain in ('street','outdoor','indoor')),
  constraint seasons_origin_check check (origin in ('schaledb', 'manual')),
  constraint seasons_period_check check (starts_at < ends_at)
);
create index seasons_filter_idx on seasons (region, content, boss_key);

create table season_armor_types (
  season_id       bigint      not null references seasons (id),
  armor_type      varchar(16) not null,
  open_difficulty varchar(16) not null,
  primary key (season_id, armor_type),
  constraint season_armor_types_armor_check check (armor_type in ('light','heavy','special','elastic','composite')),
  constraint season_armor_types_difficulty_check check (open_difficulty in ('normal','hard','very_hard','hardcore','extreme','insane','torment','lunatic'))
);

create table base_data_corrections (
  entity          varchar(16)  not null,
  entity_key      varchar(64)  not null,               -- '10000' | 'binah' | 'jp/total_assault/98'
  field           varchar(32)  not null,               -- camelCase, whitelisted per entity in Kotlin
  corrected_value jsonb        not null,               -- JSON null = corrected to empty
  origin          varchar(16)  not null,               -- file | admin
  note            varchar(500),
  updated_at      timestamptz  not null,
  primary key (entity, entity_key, field),
  constraint corrections_entity_check check (entity in ('student', 'boss', 'season')),
  constraint corrections_origin_check check (origin in ('file', 'admin'))
);
