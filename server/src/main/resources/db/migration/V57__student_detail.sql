-- Step 12 redo: the student detail's data (spec 6.2 `students`, `operation_flags`; Step 12 plan
-- A4.3, A7, A8). Schema only: the import fills these from P1 on, the picture fill from A1 on.
--
-- students: typed columns for what 학생부 filters and sorts on, as SchaleDB has them (`School`,
-- `Club`, `WeaponType`, the three `*BattleAdaptation` numbers 0–5, `FavorAlts` costume ids), and
-- `detail`, the detail-only blocks (stats, weapon, 애용품, skills, profile, favourite gifts) in our
-- own shape, read and written through one strict mapper. Its game text sits under keys per kind,
-- so a `game_text_hidden` row clears one kind with one update. All null until the next import.
-- `source` stays the import's facts snapshot (StudentFacts) and carries no game text.
alter table students
  add column school             varchar(32),
  add column club               varchar(64),
  add column weapon_type        varchar(16),
  add column street_adaptation  smallint,
  add column outdoor_adaptation smallint,
  add column indoor_adaptation  smallint,
  add column favor_alts         int[],
  add column detail             jsonb,
  add constraint students_adaptation_check check (
    street_adaptation between 0 and 5
    and outdoor_adaptation between 0 and 5
    and indoor_adaptation between 0 and 5
  );

-- The detail's pictures, one row per kind and the code SchaleDB uses for it (spec 11.1; plan A8).
-- A person uploads the files, then a fill command finds them in the store and writes the key, with
-- 'upload' as source_url and copied_from, as event_pictures. The import never writes them. The
-- table starts empty; a missing picture falls back (plan A7).
--
-- kind and code: 'school' the school code (`School`, emblem), 'weapon' `WeaponImg`, 'skill' the
-- skill `Icon`, 'equipment' the equipment category and tier, 'gear' and 'gift' the item id.
-- storage_key: under the kind's prefix, null only on a row made to take a picture down before it
-- was filled. taken_down: this picture was taken down (spec 11.2); the API then sends no address
-- and the fill never writes the row. assets_taken_down on a prefix covers a whole kind as well.
create table detail_pictures (
  kind        varchar(16)  not null,
  code        varchar(100) not null,
  storage_key varchar(200),
  source_url  varchar(500),
  copied_from varchar(500),
  taken_down  boolean      not null default false,
  created_at  timestamptz  not null,
  updated_at  timestamptz  not null,
  primary key (kind, code),
  constraint detail_pictures_kind_check check (
    kind in ('school', 'weapon', 'skill', 'equipment', 'gear', 'gift')
  ),
  constraint detail_pictures_code_check check (code <> ''),
  constraint detail_pictures_key_check check (
    storage_key is null
    or (kind = 'school' and storage_key like 'ui/school/%')
    or (kind = 'weapon' and storage_key like 'students/weapon/%')
    or (kind = 'skill' and storage_key like 'students/skill-icon/%')
    or (kind = 'equipment' and storage_key like 'items/equipment/%')
    or (kind = 'gear' and storage_key like 'items/gear/%')
    or (kind = 'gift' and storage_key like 'items/gift/%')
  )
);

-- game_text_hidden: one kind of game text is taken down (plan A7). Its scope is the kind, not a
-- key prefix; the other flags keep the prefix rule ('' or ending in '/').
alter table operation_flags drop constraint operation_flags_flag_check;
alter table operation_flags add constraint operation_flags_flag_check
  check (flag in ('assets_taken_down', 'official_lines_hidden', 'game_text_hidden'));

alter table operation_flags drop constraint operation_flags_scope_check;
alter table operation_flags add constraint operation_flags_scope_check check (
  (flag = 'game_text_hidden' and scope in ('skills', 'weapon', 'profile', 'equipment', 'gear', 'gifts'))
  or (flag <> 'game_text_hidden' and (scope = '' or scope like '%/'))
);
