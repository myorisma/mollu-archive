-- The 미래시 pickup zone's pictures (spec 8 `GET /icons` `gacha`, 11.1; design standard 55): kind
-- 'gacha', pickup ("Pick Up!", the zone's tab) and new (the "New" sticker on a 신규 student), under
-- ui/gacha/. A person uploads the files pinned in the code (ui-gacha), then fill-ui-sprites finds them
-- in the store and writes the key, with 'upload' as source_url and copied_from. Until then the key is
-- null and the zone shows text in their place. The other lines keep V32.
alter table ui_icons drop constraint ui_icons_code_check;

alter table ui_icons add constraint ui_icons_code_check check (
  (kind = 'terrain' and code in ('street', 'outdoor', 'indoor'))
  or (kind = 'type' and code in ('attack', 'defense'))
  or (kind = 'class' and code in ('striker', 'special'))
  or (kind = 'sprite' and code in (
    'card-star', 'card-weapon-star', 'card-digits', 'card-role-tab', 'card-assist', 'card-ground',
    'role-dealer', 'role-tanker', 'role-healer', 'role-supporter', 'role-vehicle',
    'undo', 'btn-sub-pattern', 'btn-ok-pattern', 'btn-fin-pattern', 'heart', 'manual-control'
  ))
  or (kind = 'coming-soon' and code in ('soon-video', 'soon-poster'))
  or (kind = 'gacha' and code in ('pickup', 'new'))
);

insert into ui_icons (kind, code, source_url) values
  ('gacha', 'pickup', null),
  ('gacha', 'new', null);
