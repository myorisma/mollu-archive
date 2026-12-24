-- The event currency names are on (spec 11.1 "Exception: event currency names"): the user chose
-- to show them on the 이벤트 스토리 bonus list headings (2026-12-24). V70 shipped them taken down
-- with this row; deleting it is the switch, and the next base data import fills the names.
-- To take them down again, insert the row again and run the import: it clears the stored names.
delete from operation_flags where flag = 'game_text_hidden' and scope = 'currencies';
