-- The manual-control hand (spec 8 `GET /icons` `block.manualControl`, 11.1; design standard 32.9):
-- one more 'sprite' row, manual-control (the hand before a player-controlled gimmick or common
-- block). Uploaded and filled like the other sprites; until then the key is null and the screen
-- draws its SVG hand. The coming-soon line keeps V31 (the 준비 중 clip) allowed.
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
);

insert into ui_icons (kind, code, source_url) values
  ('sprite', 'manual-control', null);
