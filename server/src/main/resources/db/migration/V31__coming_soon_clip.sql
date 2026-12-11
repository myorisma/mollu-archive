-- The 준비 중 clip (spec 11.1 "준비 중 animation", 8 `GET /icons` `comingSoon`): kind 'coming-soon',
-- soon-video (the MP4) and soon-poster (an optional still of its first frame), under ui/coming-soon/.
-- A person uploads the files pinned in the code (coming-soon), then fill-ui-sprites finds them in the
-- store and writes the key, with 'upload' as source_url and copied_from. Until then, and for a file
-- with no pin (the poster for now), the key is null and the 준비 중 page is text only.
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
  or (kind = 'coming-soon' and code in ('soon-video', 'soon-poster'))
);

insert into ui_icons (kind, code, source_url) values
  ('coming-soon', 'soon-video', null),
  ('coming-soon', 'soon-poster', null);
