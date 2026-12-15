-- The admin's reason on each card picture a family removal takes, copies included (spec 6.2
-- `card_pictures.removed_note`, 11.4 "The author is told"; design standard 60). It stays with the
-- row's 30-day record, so the author of every tactic of the family sees why.
alter table card_pictures add column removed_note varchar(500);
