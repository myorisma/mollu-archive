-- Japan ranking statistics (japan ranking stats plan 7): what the import keeps of one raid's two
-- files, the `.db` (teams) and the parquet (every run's rank and score). No run is stored and no
-- `crunid`, except the one clear per row of ranking_fewest_weapon_clears. An import replaces one
-- season in one transaction: the child rows go with their ranking_raids row.
--
-- armor_type is null for 총력전. difficulty is null where a run's difficulty is not known: a 총력전
-- file without difficulty_stats, a 대결전 score of 0, or a 대결전 file whose counts failed a check.

create table ranking_raids (
  season_id              bigint       primary key references seasons (id),
  source                 varchar(16)  not null,
  manifest_entry         jsonb        not null,   -- the raid's entry as read, to see later whether it changed
  db_etag                varchar(200),
  db_last_modified       varchar(64),            -- the HTTP header as sent, to be sent back as it is
  db_sha256              char(64)     not null,
  runs_etag              varchar(200),
  runs_last_modified     varchar(64),
  runs_sha256            char(64)     not null,
  runs                   int          not null,   -- the parquet's runs: not the number of players
  team_runs              int          not null,   -- runs with teams (complete_runs)
  teams_complete_to_rank int          not null,   -- every run up to this rank has teams; 0 = not rank 1
  has_opening_order      boolean      not null,   -- the file has `mulligan` as numbers
  teams_left_out         varchar(300),           -- why the team tables of this raid are empty
  platinum_rank          int          not null,
  cut                    int,                    -- the score at platinum_rank; null with fewer runs
  curve                  jsonb        not null,   -- [[rank, score], ...]: within 200 points of every rank to 2x the platinum rank, 1,000 below; at most 20,000 points
  first_imported_at      timestamptz  not null,
  imported_at            timestamptz  not null,
  constraint ranking_raids_source_check check (source in ('plana', 'herdatasam', 'leerdix'))
);

create table ranking_difficulties (
  season_id   bigint      not null references ranking_raids (season_id) on delete cascade,
  armor_type  varchar(16),
  difficulty  varchar(16),
  runs        int         not null,
  team_clears int         not null,
  rank_from   int,                     -- 총력전 only: 대결전 files have no rank range per difficulty
  rank_to     int,
  score_from  int,
  score_to    int,
  constraint ranking_difficulties_armor_check check (armor_type in ('light', 'heavy', 'special', 'elastic', 'composite')),
  constraint ranking_difficulties_difficulty_check check (difficulty in ('normal', 'hard', 'very_hard', 'hardcore', 'extreme', 'insane', 'torment', 'lunatic'))
);

-- One set of parties: the same whatever the order of the parties or of the students in them.
-- parties: [{"students": [id, ...], "assists": {"id": clears}, "opening": [n, ...] | null,
-- "openingClears": n}], students in slot order of the best clear, opening aligned with them.
create table ranking_compositions (
  season_id   bigint      not null references ranking_raids (season_id) on delete cascade,
  armor_type  varchar(16),
  difficulty  varchar(16),
  students    int[]       not null,    -- every student of the set once, sorted, for include/exclude
  parties     jsonb       not null,
  party_count smallint    not null,
  clears      int         not null,
  best_rank   int         not null,
  constraint ranking_compositions_armor_check check (armor_type in ('light', 'heavy', 'special', 'elastic', 'composite')),
  constraint ranking_compositions_difficulty_check check (difficulty in ('normal', 'hard', 'very_hard', 'hardcore', 'extreme', 'insane', 'torment', 'lunatic'))
);
create index ranking_compositions_season_idx on ranking_compositions (season_id, armor_type, difficulty);
create index ranking_compositions_students_idx on ranking_compositions using gin (students);

-- builds: {"weapon2": n, ...} per appearance, own and 조력자 apart.
create table ranking_student_usage (
  season_id     bigint      not null references ranking_raids (season_id) on delete cascade,
  armor_type    varchar(16),
  difficulty    varchar(16),
  student_id    int         not null,
  clears        int         not null,
  own_clears    int         not null,
  assist_clears int         not null,
  own_builds    jsonb       not null,
  assist_builds jsonb       not null,
  constraint ranking_student_usage_armor_check check (armor_type in ('light', 'heavy', 'special', 'elastic', 'composite')),
  constraint ranking_student_usage_difficulty_check check (difficulty in ('normal', 'hard', 'very_hard', 'hardcore', 'extreme', 'insane', 'torment', 'lunatic'))
);
create index ranking_student_usage_student_idx on ranking_student_usage (student_id);

-- The one clear with the fewest 전용무기 among the player's own students; a tie goes to the best
-- rank. For 대결전 the score is the armour type's own, the rank the season's.
-- parties: [[{"id": id, "build": "weapon2", "assist": false}, ...], ...]
create table ranking_fewest_weapon_clears (
  season_id  bigint      not null references ranking_raids (season_id) on delete cascade,
  armor_type varchar(16),
  difficulty varchar(16),
  weapons    smallint    not null,
  rank       int         not null,
  score      int         not null,
  parties    jsonb       not null,
  constraint ranking_fewest_weapon_clears_armor_check check (armor_type in ('light', 'heavy', 'special', 'elastic', 'composite')),
  constraint ranking_fewest_weapon_clears_difficulty_check check (difficulty in ('normal', 'hard', 'very_hard', 'hardcore', 'extreme', 'insane', 'torment', 'lunatic'))
);

-- One row per bucket: a null armour type or difficulty is a value here. jOOQ cannot parse nulls not distinct.
/* [jooq ignore start] */
alter table ranking_difficulties add constraint ranking_difficulties_key unique nulls not distinct (season_id, armor_type, difficulty);
alter table ranking_student_usage add constraint ranking_student_usage_key unique nulls not distinct (season_id, armor_type, difficulty, student_id);
alter table ranking_fewest_weapon_clears add constraint ranking_fewest_weapon_clears_key unique nulls not distinct (season_id, armor_type, difficulty);
/* [jooq ignore stop] */
