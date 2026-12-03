-- The pattern of the white secondary button (spec 7 `GET /icons` `button.subPattern`, 11.1): a 13th
-- 'sprite' row, btn-sub-pattern, laid over the read screen's 편집. Uploaded and filled like the other
-- sprites (ui-sprites, then fill-ui-sprites); until then the key is null and the screen draws its CSS
-- facet.
alter table ui_icons drop constraint ui_icons_code_check;

alter table ui_icons add constraint ui_icons_code_check check (
  (kind = 'terrain' and code in ('street', 'outdoor', 'indoor'))
  or (kind = 'type' and code in ('attack', 'defense'))
  or (kind = 'class' and code in ('striker', 'special'))
  or (kind = 'sprite' and code in (
    'card-star', 'card-weapon-star', 'card-digits', 'card-role-tab', 'card-assist', 'card-ground',
    'role-dealer', 'role-tanker', 'role-healer', 'role-supporter', 'role-vehicle',
    'undo', 'btn-sub-pattern'
  ))
);

insert into ui_icons (kind, code, source_url) values ('sprite', 'btn-sub-pattern', null);
