-- Eleven banners of 2022-06 to 2023-05 named event 701, whose only Korean run is 2024-06-11 to
-- 06-25, so its pickup panel listed their students. The banner file now names no event for them;
-- the event fill never clears a value, so the loaded rows are cleared here. A row an admin has since
-- set to another event is left alone.
update recruitment_banners
set event_id = null, updated_at = now()
where event_id = 701
  and (source_url, pickup_student_id) in (
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=1784785', 20008),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=1969154', 10042),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=1969154', 10019),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=1969154', 10005),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=1969154', 10004),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=2022675', 10048),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=2022675', 10000),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=2022675', 10024),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=2022675', 10015),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=2124763', 20020),
    ('https://forum.nexon.com/bluearchive/board_view?board=1018&thread=2124763', 10001)
  );
