-- The six terrain aptitude faces of the student detail's 지형 적성 (spec 8 `GET /icons`
-- `terrainAptitude`, 11.1; design standard 68.17): kind 'terrain-aptitude', d to ss, under
-- ui/icons/terrain-aptitude/. A person uploads the files pinned in the code (ui-terrain-aptitude),
-- then fill-ui-sprites finds them in the store and writes the key. Until then the key is null and the
-- screen shows the letter alone. The other lines keep V77.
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
  or (kind = 'gacha' and code in ('pickup', 'new', 'first'))
  or (kind = 'gift-grade' and code in ('best', 'love', 'like'))
  or (kind = 'terrain-aptitude' and code in ('d', 'c', 'b', 'a', 's', 'ss'))
  or (kind = 'brand' and code in ('x-black', 'x-white', 'youtube'))
);

insert into ui_icons (kind, code, source_url) values
  ('terrain-aptitude', 'd', null),
  ('terrain-aptitude', 'c', null),
  ('terrain-aptitude', 'b', null),
  ('terrain-aptitude', 'a', null),
  ('terrain-aptitude', 's', null),
  ('terrain-aptitude', 'ss', null);
