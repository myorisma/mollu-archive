-- 보스 통계 (japan ranking stats plan 11): a cut, a curve and score bars per 대결전 armour type, the
-- number of parties by rank band, rank groups of the sets and the usage, and the clears by rank.
-- Every row goes with its ranking_raids row, in the import's one transaction. A season stored before
-- this has none of them until it is imported again.

-- One 대결전 armour type, by that type's own scores without the zeros. cut: the score at the
-- season's platinum rank in that order, null with fewer runs. curve and score_bars: as in
-- ranking_raids, score_bars with "near" where the steps of 10,000 points are too wide.
create table ranking_armor_scores (
  season_id  bigint      not null references ranking_raids (season_id) on delete cascade,
  armor_type varchar(16) not null,
  runs       int         not null,
  cut        int,
  curve      jsonb       not null,
  score_bars jsonb       not null,
  primary key (season_id, armor_type),
  constraint ranking_armor_scores_armor_check check (armor_type in ('light', 'heavy', 'special', 'elastic', 'composite'))
);

-- The clears with teams from rank 1 down to rank_to (100, 500, ... 20,000; only bands every run
-- down to which has teams), by their number of parties. Per armour type in a 대결전, by the season's rank.
create table ranking_party_counts (
  season_id  bigint      not null references ranking_raids (season_id) on delete cascade,
  armor_type varchar(16),
  rank_to    int         not null,
  parties    smallint    not null,
  clears     int         not null,
  constraint ranking_party_counts_armor_check check (armor_type in ('light', 'heavy', 'special', 'elastic', 'composite'))
);

-- Rank groups: a row with rank_to holds every clear down to that rank, over all difficulties, and has
-- no difficulty. Usage: rank 1,000 and the platinum rank; sets: the platinum rank only. Null: by difficulty.
alter table ranking_compositions add column rank_to int;
drop index ranking_compositions_season_idx;
create index ranking_compositions_season_idx on ranking_compositions (season_id, armor_type, difficulty, rank_to);
alter table ranking_student_usage add column rank_to int;

-- The clears down to the platinum rank, 50 a page in rank order, as compact JSON text read a whole page
-- at a time: [[rank, score, [[[studentId, build, assist], ...], ...]], ...]. In a 대결전 one list per
-- armour type, by the season's rank, with that type's score. Clears left out of the sets are left out.
create table ranking_clear_pages (
  season_id  bigint      not null references ranking_raids (season_id) on delete cascade,
  armor_type varchar(16),
  page       int         not null,
  first_rank int         not null,
  last_rank  int         not null,
  clears     smallint    not null,
  items      text        not null,
  constraint ranking_clear_pages_armor_check check (armor_type in ('light', 'heavy', 'special', 'elastic', 'composite'))
);

-- A null armour type is a value here. jOOQ cannot parse nulls not distinct.
/* [jooq ignore start] */
alter table ranking_party_counts add constraint ranking_party_counts_key unique nulls not distinct (season_id, armor_type, rank_to, parties);
alter table ranking_student_usage drop constraint ranking_student_usage_key;
alter table ranking_student_usage add constraint ranking_student_usage_key unique nulls not distinct (season_id, armor_type, difficulty, student_id, rank_to);
alter table ranking_clear_pages add constraint ranking_clear_pages_key unique nulls not distinct (season_id, armor_type, page);
/* [jooq ignore stop] */
