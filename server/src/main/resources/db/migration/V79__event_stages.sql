-- 이벤트 스토리 stages (spec 7, 11.1 "Exception: event stage names"): the 퀘스트 (Difficulty 1) and
-- 챌린지 (Difficulty 2) rows of SchaleDB events.min.json `Stages`, filled by the base data import
-- (rows that leave the source are deleted).
--
-- stage_id is SchaleDB's stage Id; event_id the base event ID, no foreign key, as event_currencies.
-- name is null while game_text_hidden 'event_stages' is on. star_condition is `StarCondition` as it
-- is (not shown yet); challenge_seconds and challenge_turns are `ChallengeCondition` Time and Turns.
-- One of number (`Stage` as a whole number), stage_label (`Stage` as read otherwise, such as "EX")
-- and area (a field row's `Area`) is set. armor_types holds the codes we know; other_armor the
-- `ArmorTypes` names we do not, such as "Normal", as read.
create table event_stages (
  stage_id          int          primary key,
  event_id          int          not null,
  kind              varchar(16)  not null,
  number            int,
  stage_label       varchar(16),
  area              int,
  name              varchar(100),
  level             int          not null,
  terrain           varchar(16)  not null,
  armor_types       varchar(16)[] not null,
  other_armor       varchar(16)[] not null,
  star_condition    int[],
  challenge_seconds int,
  challenge_turns   int,
  updated_at        timestamptz  not null,
  constraint event_stages_stage_id_check check (stage_id > 0),
  constraint event_stages_event_id_check check (event_id > 0),
  constraint event_stages_kind_check check (kind in ('quest', 'challenge')),
  constraint event_stages_number_check check (number > 0),
  constraint event_stages_area_check check (area > 0),
  constraint event_stages_terrain_check check (terrain in ('street', 'outdoor', 'indoor')),
  constraint event_stages_seconds_check check (challenge_seconds is null or challenge_seconds > 0),
  constraint event_stages_turns_check check (challenge_turns is null or challenge_turns > 0)
);

create index event_stages_event_idx on event_stages (event_id);

-- The ignore comments: jOOQ generates code from these files and its parser reads `level` here as
-- its LEVEL keyword, and it has no num_nonnulls. A check adds no column, so the generated code
-- loses nothing.
/* [jooq ignore start] */
alter table event_stages add constraint event_stages_level_check check (level > 0);
alter table event_stages add constraint event_stages_place_check check (num_nonnulls(number, stage_label, area) = 1);
/* [jooq ignore stop] */

-- The takedown scope of the stage names (spec 11.1): with the row on, the import writes no names,
-- clears the stored ones, and the API gives null.
alter table operation_flags drop constraint operation_flags_scope_check;
alter table operation_flags add constraint operation_flags_scope_check check (
  (flag = 'game_text_hidden'
    and scope in ('skills', 'weapon', 'profile', 'equipment', 'gear', 'gifts', 'currencies', 'boss_skills',
      'event_stages'))
  or (flag <> 'game_text_hidden' and (scope = '' or scope like '%/'))
);
