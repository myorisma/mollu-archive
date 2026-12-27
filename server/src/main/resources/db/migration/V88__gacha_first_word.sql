-- 내 모집 기록's 초회 mark from 2026-12-28 (spec 8 `GET /icons` `gacha.first`, 11.1; design standard
-- 103): the 「초회!」 lettering, kind 'gacha', a new code first-word under ui/gacha/. A new code
-- because the clock file of code first is already in the store under that name. A person uploads
-- the file pinned in the code (ui-gacha), then fill-ui-sprites finds it in the store and writes the
-- key. Until then the key is null and the screen writes 「초회!」. The other lines keep V87.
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
  or (kind = 'gacha' and code in ('pickup', 'new', 'first', 'first-word'))
  or (kind = 'gift-grade' and code in ('best', 'love', 'like'))
  or (kind = 'terrain-aptitude' and code in ('d', 'c', 'b', 'a', 's', 'ss'))
  or (kind = 'brand' and code in ('x-black', 'x-white', 'youtube'))
);

insert into ui_icons (kind, code, source_url) values ('gacha', 'first-word', null);
