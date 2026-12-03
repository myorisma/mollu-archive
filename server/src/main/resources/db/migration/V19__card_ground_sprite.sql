-- The formation card's portrait ground (spec 7 `GET /icons`, 11.1): a 12th 'sprite' row, card-ground,
-- the pale sky plate behind the face, the same for every attack type. Uploaded and filled like the
-- other sprites (ui-sprites, then fill-ui-sprites); until then the key is null and the screen draws
-- its CSS ground.
alter table ui_icons drop constraint ui_icons_code_check;

alter table ui_icons add constraint ui_icons_code_check check (
  (kind = 'terrain' and code in ('street', 'outdoor', 'indoor'))
  or (kind = 'type' and code in ('attack', 'defense'))
  or (kind = 'class' and code in ('striker', 'special'))
  or (kind = 'sprite' and code in (
    'card-star', 'card-weapon-star', 'card-digits', 'card-role-tab', 'card-assist', 'card-ground',
    'role-dealer', 'role-tanker', 'role-healer', 'role-supporter', 'role-vehicle',
    'undo'
  ))
);

insert into ui_icons (kind, code, source_url) values ('sprite', 'card-ground', null);
