-- The game UI pictures of the formation card and the undo buttons (spec 7 `GET /icons`, 11.1,
-- direction.md 27): kind 'sprite', one row per picture under ui/sprite/. Like the class lettering,
-- a person uploads the files from a local folder (ui-sprites), then fill-ui-sprites finds them in
-- the store and writes the key, with 'upload' as source_url and copied_from. Until then the key is
-- null and the screen draws its CSS and text stand-ins.
--
-- card-star: the student's star grade star; card-weapon-star: the unique weapon's star;
-- card-digits: the digit sheet (0 to 4 on the top row, 5 to 9 below); card-role-tab: the role tab
-- shape; card-assist: the hanging assist badge; role-*: the five role icons, by the student's
-- tactic_role code; undo: the undo icon.
alter table ui_icons drop constraint ui_icons_code_check;

alter table ui_icons add constraint ui_icons_code_check check (
  (kind = 'terrain' and code in ('street', 'outdoor', 'indoor'))
  or (kind = 'type' and code in ('attack', 'defense'))
  or (kind = 'class' and code in ('striker', 'special'))
  or (kind = 'sprite' and code in (
    'card-star', 'card-weapon-star', 'card-digits', 'card-role-tab', 'card-assist',
    'role-dealer', 'role-tanker', 'role-healer', 'role-supporter', 'role-vehicle',
    'undo'
  ))
);

insert into ui_icons (kind, code, source_url) values
  ('sprite', 'card-star', null),
  ('sprite', 'card-weapon-star', null),
  ('sprite', 'card-digits', null),
  ('sprite', 'card-role-tab', null),
  ('sprite', 'card-assist', null),
  ('sprite', 'role-dealer', null),
  ('sprite', 'role-tanker', null),
  ('sprite', 'role-healer', null),
  ('sprite', 'role-supporter', null),
  ('sprite', 'role-vehicle', null),
  ('sprite', 'undo', null);
