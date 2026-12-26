-- 이벤트 스토리 (spec 6.2, S-events): the event currencies of SchaleDB items.min.json and their bonus
-- students, filled by the base data import (rows that leave the source are deleted).
--
-- event_currencies: one item with an integer EventId and a non-empty EventBonus. event_id is the
-- base event ID as the items give it; no foreign key, as students.welfare_event_id. name is null
-- while the 11.1 exception is off or taken down (game_text_hidden scope 'currencies').
create table event_currencies (
  item_id    int          primary key,
  event_id   int          not null,
  name       varchar(100),
  updated_at timestamptz  not null,
  constraint event_currencies_item_id_check check (item_id > 0),
  constraint event_currencies_event_id_check check (event_id > 0)
);

create index event_currencies_event_idx on event_currencies (event_id);

-- event_bonus_students: list 'first' is EventBonus, 'rerun' EventBonusRerun. student_id has no
-- foreign key: the import skips a student we do not have. bonus_bp is SchaleDB's value as it is.
create table event_bonus_students (
  item_id    int         not null references event_currencies (item_id) on delete cascade,
  list       varchar(8)  not null,
  region     varchar(8)  not null,
  student_id int         not null,
  bonus_bp   int         not null,
  primary key (item_id, list, region, student_id),
  constraint event_bonus_students_list_check check (list in ('first', 'rerun')),
  constraint event_bonus_students_region_check check (region in ('jp', 'global')),
  constraint event_bonus_students_bonus_bp_check check (bonus_bp > 0)
);

-- The currency names ship taken down (spec 11.1 "Exception: event currency names"): the screen
-- shows "재화 n" until this row is deleted and the next import fills the names.
alter table operation_flags drop constraint operation_flags_scope_check;
alter table operation_flags add constraint operation_flags_scope_check check (
  (flag = 'game_text_hidden'
    and scope in ('skills', 'weapon', 'profile', 'equipment', 'gear', 'gifts', 'currencies'))
  or (flag <> 'game_text_hidden' and (scope = '' or scope like '%/'))
);

insert into operation_flags (flag, scope, note, set_at)
values ('game_text_hidden', 'currencies', 'Event currency names: shipped off until the user agrees (spec 11.1).', now());
