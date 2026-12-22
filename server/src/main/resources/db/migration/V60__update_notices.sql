-- The home's 업데이트 소식 (plan 2026-12-22-home-update-news, 3.1): one row per official update
-- notice of the Korean or the Japanese server, entered by hand on /admin/schedule. The title is the
-- official notice title as it is (user decision 2026-12-22); the body is never stored. Not tied to
-- schedule_entries: a notice may have entries there or none.
create table update_notices (
  id          bigint        generated always as identity primary key,
  source_url  varchar(500)  not null,  -- the official notice
  region      varchar(16)   not null,
  notice_date date          not null,
  title       varchar(200)  not null,
  created_at  timestamptz   not null,
  updated_at  timestamptz   not null,
  constraint update_notices_source_url_key unique (source_url),
  constraint update_notices_region_check check (region in ('kr', 'jp')),
  constraint update_notices_source_url_check check (source_url like 'https://%'),
  constraint update_notices_title_check check (char_length(title) between 1 and 200)
);
-- The home reads the latest per region.
create index update_notices_region_date_idx on update_notices (region, notice_date desc);
