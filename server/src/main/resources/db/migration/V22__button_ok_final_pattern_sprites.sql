-- The patterns of the blue confirm and the yellow final buttons (spec 7 `GET /icons`
-- `button.okPattern` and `button.finalPattern`, 11.1): two more 'sprite' rows, btn-ok-pattern (the
-- login popup's 로그인 and 동의하고 로그인) and btn-fin-pattern (가입하기). Uploaded and filled like
-- the other sprites; until then the key is null and the screen draws its CSS fallback.
alter table ui_icons drop constraint ui_icons_code_check;

alter table ui_icons add constraint ui_icons_code_check check (
  (kind = 'terrain' and code in ('street', 'outdoor', 'indoor'))
  or (kind = 'type' and code in ('attack', 'defense'))
  or (kind = 'class' and code in ('striker', 'special'))
  or (kind = 'sprite' and code in (
    'card-star', 'card-weapon-star', 'card-digits', 'card-role-tab', 'card-assist', 'card-ground',
    'role-dealer', 'role-tanker', 'role-healer', 'role-supporter', 'role-vehicle',
    'undo', 'btn-sub-pattern', 'btn-ok-pattern', 'btn-fin-pattern'
  ))
);

insert into ui_icons (kind, code, source_url) values
  ('sprite', 'btn-ok-pattern', null),
  ('sprite', 'btn-fin-pattern', null);
