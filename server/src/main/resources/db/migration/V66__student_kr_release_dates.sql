-- 출시일 (spec 8 `releasedOn`): a student's Korean release day, read by hand from a Korean official
-- notice. It wins over the first pickup banner's start. The base-data import never writes or deletes
-- these rows; a later migration adds them, each with the notice it came from.
create table student_kr_release_dates (
  student_id  int          primary key references students (id),
  released_on date         not null,
  source_url  varchar(500) not null,
  constraint student_kr_release_dates_source_url_check check (source_url like 'https://%')
);
