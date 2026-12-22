-- The official X and YouTube marks of the home's 공식 링크 (spec 8 `GET /home` `officialMarks`, 11.1,
-- design standard 74): kind 'brand', x-black, x-white and youtube, under their own prefix brand/
-- (not ui/, so that a takedown of one does not touch the other). A person uploads the owners' files
-- pinned in the code (brand-marks), then fill-ui-sprites finds them in the store and writes the key.
-- Until then the key is null. The other lines keep V58.
alter table ui_icons drop constraint ui_icons_code_check;

alter table ui_icons add constraint ui_icons_code_check check (
  (kind = 'terrain' and code in ('street', 'outdoor', 'indoor'))
  or (kind = 'type' and code in ('attack', 'defense'))
  or (kind = 'class' and code in ('striker', 'special'))
  or (kind = 'sprite' and code in (
    'card-star', 'card-weapon-star', 'card-digits', 'card-role-tab', 'card-assist', 'card-ground',
    'role-dealer', 'role-tanker', 'role-healer', 'role-supporter', 'role-vehicle',
    'undo', 'btn-sub-pattern', 'btn-ok-pattern', 'btn-fin-pattern', 'btn-red-pattern', 'heart',
    'manual-control'
  ))
  or (kind = 'coming-soon' and code in ('soon-video', 'soon-poster'))
  or (kind = 'gacha' and code in ('pickup', 'new'))
  or (kind = 'gift-grade' and code in ('best', 'love', 'like'))
  or (kind = 'brand' and code in ('x-black', 'x-white', 'youtube'))
);

-- V12 allowed ui/ keys only.
alter table ui_icons drop constraint ui_icons_storage_key_check;

alter table ui_icons add constraint ui_icons_storage_key_check check (
  storage_key is null or storage_key like 'ui/%' or storage_key like 'brand/%'
);

insert into ui_icons (kind, code, source_url) values
  ('brand', 'x-black', null),
  ('brand', 'x-white', null),
  ('brand', 'youtube', null);
