-- The 조력자 찾기 numbers the admin sets on 설정 (assist board plan 5.4, 5.5, 14 R2), typed columns
-- of the one app_settings row: the open, 마감 and auto-hidden posts a member may have per server
-- (빌려줘요, 구해요), and the members with a pending report that auto-hide a post. Each is a whole
-- number from 1 to 100, smallint.
alter table app_settings
  add column assist_lend_max         smallint not null default 10,
  add column assist_seek_max         smallint not null default 5,
  add column assist_report_threshold smallint not null default 5,
  add constraint app_settings_assist_check check (
    assist_lend_max between 1 and 100
    and assist_seek_max between 1 and 100
    and assist_report_threshold between 1 and 100
  );
