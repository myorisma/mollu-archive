-- Student aliases (spec 6.2 `student_aliases`, step 11f): other names the student picker finds a
-- student by. The base data import rebuilds the `rule` and `schaledb` rows on every run and makes
-- the `file` rows equal to base-data/student-aliases.json. One alias belongs to one student (two
-- forms of one student may share it); the import decides that, not a constraint. Tactic documents
-- do not point at these rows, so they may be deleted.
create table student_aliases (
  student_id int          not null references students (id) on delete cascade,
  alias      varchar(100) not null,
  source     varchar(16)  not null,
  enabled    boolean      not null,
  primary key (student_id, alias),
  constraint student_aliases_source_check check (source in ('rule', 'schaledb', 'file'))
);
