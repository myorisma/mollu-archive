-- Step 4: the source address the current image_key was copied from. The copy command compares it
-- with image_source_url to find students whose source changed. Both image columns are written by
-- the copy command only; the import never touches them.
alter table students add column image_copied_from varchar(500);

-- Operation flags. A row means the flag is on. Kept in the database so that pg_dump carries it
-- through a restore or a rebuilt server. 'assets_taken_down': assets under the key prefix in
-- scope were taken down on request (spec 11.2); '' means every asset. Copy commands for a prefix
-- that a row covers refuse to run.
create table operation_flags (
  flag    varchar(64)  not null,
  scope   varchar(200) not null,
  note    varchar(500),
  set_at  timestamptz  not null,
  constraint operation_flags_pkey primary key (flag, scope),
  constraint operation_flags_flag_check check (flag in ('assets_taken_down')),
  constraint operation_flags_scope_check check (scope = '' or scope like '%/')
);
