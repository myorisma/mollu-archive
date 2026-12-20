-- The pattern of the red danger button (spec 7 `GET /icons` `button.dangerPattern`, 11.1;
-- direction.md 5.2 "Four colours by role"): one more 'sprite' row, btn-red-pattern
-- ("btn-danger-pattern" is longer than `ui_icons.code`, varchar(16)). Uploaded and filled like
-- the other sprites; until then the key is null and the screen draws its CSS fallback.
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
);

insert into ui_icons (kind, code, source_url) values
  ('sprite', 'btn-red-pattern', null);
