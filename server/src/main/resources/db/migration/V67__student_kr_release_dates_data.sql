-- Korean release dates from official notices (docs research 2026-12-23: docs PR 565 at 6553dc7, "Dates to
-- store"; docs PR 566 at 15c48322, "Launch roster by the user's statement", 2021-11-09 for 19 students the
-- user said were on the roster from launch, 2026-12-23), one row per student.
-- A student the schema does not have yet (a fresh test schema has none) is skipped. A database where
-- Flyway runs before the first base-data import (a fresh clone, e2e, a rebuilt database) skips every
-- row, so an empty table there is expected.
-- A future row for a two-form student stores both forms, one row each.

-- Plain PostgreSQL inserts, which the jOOQ schema reader skips.
/* [jooq ignore start] */

insert into student_kr_release_dates (student_id, released_on, source_url)
select 10001, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598872' where exists (select 1 from students where id = 10001);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 10003, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598876' where exists (select 1 from students where id = 10003);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 10004, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1589695' where exists (select 1 from students where id = 10004);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 10006, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1589694' where exists (select 1 from students where id = 10006);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 10007, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593951' where exists (select 1 from students where id = 10007);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 10008, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593947' where exists (select 1 from students where id = 10008);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 10009, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593935' where exists (select 1 from students where id = 10009);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 10011, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1601704' where exists (select 1 from students where id = 10011);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 10012, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598874' where exists (select 1 from students where id = 10012);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 10013, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1601694' where exists (select 1 from students where id = 10013);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13000, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593944' where exists (select 1 from students where id = 13000);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13001, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1601698' where exists (select 1 from students where id = 13001);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13002, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593938' where exists (select 1 from students where id = 13002);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13003, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1601693' where exists (select 1 from students where id = 13003);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13004, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1583669' where exists (select 1 from students where id = 13004);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13005, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1586485' where exists (select 1 from students where id = 13005);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13006, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1586484' where exists (select 1 from students where id = 13006);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13007, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593934' where exists (select 1 from students where id = 13007);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13008, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1583664' where exists (select 1 from students where id = 13008);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13009, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1601697' where exists (select 1 from students where id = 13009);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 13010, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598871' where exists (select 1 from students where id = 13010);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16000, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1586482' where exists (select 1 from students where id = 16000);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16001, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593942' where exists (select 1 from students where id = 16001);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16002, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593953' where exists (select 1 from students where id = 16002);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16003, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598880' where exists (select 1 from students where id = 16003);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16004, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1601696' where exists (select 1 from students where id = 16004);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16005, date '2022-02-22', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1643180' where exists (select 1 from students where id = 16005);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16006, date '2022-03-22', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1655707' where exists (select 1 from students where id = 16006);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16007, date '2022-07-12', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1798618' where exists (select 1 from students where id = 16007);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16008, date '2022-09-06', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1855627' where exists (select 1 from students where id = 16008);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16009, date '2022-11-29', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1939410' where exists (select 1 from students where id = 16009);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16010, date '2023-03-28', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2066697' where exists (select 1 from students where id = 16010);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16011, date '2023-04-25', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2105477' where exists (select 1 from students where id = 16011);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16012, date '2023-06-27', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2176692' where exists (select 1 from students where id = 16012);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16013, date '2024-01-30', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2478961' where exists (select 1 from students where id = 16013);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16014, date '2024-07-23', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2603029' where exists (select 1 from students where id = 16014);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16015, date '2024-10-22', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2664315' where exists (select 1 from students where id = 16015);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16016, date '2025-04-15', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2804097' where exists (select 1 from students where id = 16016);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16017, date '2025-09-23', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3141076' where exists (select 1 from students where id = 16017);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16018, date '2026-03-10', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3381948' where exists (select 1 from students where id = 16018);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16019, date '2026-05-26', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3429786' where exists (select 1 from students where id = 16019);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 16020, date '2026-08-18', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3515599' where exists (select 1 from students where id = 16020);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 20000, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598870' where exists (select 1 from students where id = 20000);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 20001, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593946' where exists (select 1 from students where id = 20001);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 20002, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1601701' where exists (select 1 from students where id = 20002);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 23000, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598886' where exists (select 1 from students where id = 23000);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 23001, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593941' where exists (select 1 from students where id = 23001);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 23002, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598889' where exists (select 1 from students where id = 23002);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 23003, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593950' where exists (select 1 from students where id = 23003);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 23004, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598868' where exists (select 1 from students where id = 23004);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 23005, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1583674' where exists (select 1 from students where id = 23005);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26000, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1589692' where exists (select 1 from students where id = 26000);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26001, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593949' where exists (select 1 from students where id = 26001);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26002, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1593940' where exists (select 1 from students where id = 26002);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26003, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598888' where exists (select 1 from students where id = 26003);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26004, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598882' where exists (select 1 from students where id = 26004);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26005, date '2021-11-09', 'https://forum.nexon.com/bluearchive/board_view?board=1043&thread=1598884' where exists (select 1 from students where id = 26005);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26006, date '2022-01-11', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1624505' where exists (select 1 from students where id = 26006);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26007, date '2023-01-17', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1986626' where exists (select 1 from students where id = 26007);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26008, date '2023-01-31', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2001279' where exists (select 1 from students where id = 26008);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26009, date '2023-10-31', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2317450' where exists (select 1 from students where id = 26009);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26010, date '2023-12-19', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2442388' where exists (select 1 from students where id = 26010);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26011, date '2024-04-30', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2556245' where exists (select 1 from students where id = 26011);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26012, date '2024-12-24', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2700706' where exists (select 1 from students where id = 26012);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26013, date '2025-01-23', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2715951' where exists (select 1 from students where id = 26013);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26014, date '2025-07-08', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=2998604' where exists (select 1 from students where id = 26014);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26015, date '2025-12-16', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3281034' where exists (select 1 from students where id = 26015);
insert into student_kr_release_dates (student_id, released_on, source_url)
select 26016, date '2026-11-10', 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=3566313' where exists (select 1 from students where id = 26016);

/* [jooq ignore stop] */
