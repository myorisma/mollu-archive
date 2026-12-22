-- The three gift-grade faces of the student detail's favourite gifts (spec 8 `GET /icons`
-- `giftGrade`, design standard 68.8): kind 'gift-grade', best, love and like, under ui/gift-grade/.
-- A person uploads the files pinned in the code (ui-gift-grade), then fill-ui-sprites finds them in
-- the store and writes the key. Until then the key is null. The other lines keep V56.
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
);

insert into ui_icons (kind, code, source_url) values
  ('gift-grade', 'best', null),
  ('gift-grade', 'love', null),
  ('gift-grade', 'like', null);
