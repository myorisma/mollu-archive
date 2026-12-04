-- The like heart (spec 8 `GET /icons` `common.heart`, 11.1): one more 'sprite' row, heart (the
-- pressed like button of the read screen and the like mark of the tactic list card). Uploaded and
-- filled like the other sprites; until then the key is null and the screen draws its CSS heart.
alter table ui_icons drop constraint ui_icons_code_check;

alter table ui_icons add constraint ui_icons_code_check check (
  (kind = 'terrain' and code in ('street', 'outdoor', 'indoor'))
  or (kind = 'type' and code in ('attack', 'defense'))
  or (kind = 'class' and code in ('striker', 'special'))
  or (kind = 'sprite' and code in (
    'card-star', 'card-weapon-star', 'card-digits', 'card-role-tab', 'card-assist', 'card-ground',
    'role-dealer', 'role-tanker', 'role-healer', 'role-supporter', 'role-vehicle',
    'undo', 'btn-sub-pattern', 'btn-ok-pattern', 'btn-fin-pattern', 'heart'
  ))
);

insert into ui_icons (kind, code, source_url) values
  ('sprite', 'heart', null);
