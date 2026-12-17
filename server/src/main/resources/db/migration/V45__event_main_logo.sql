-- The home's event main picture and title logo (spec 6.2 event_pictures, 11.1; home plan 2a): two
-- more kinds. The key check already ties the prefix to the kind (events/main/, events/logo/).
alter table event_pictures drop constraint event_pictures_kind_check;
alter table event_pictures
  add constraint event_pictures_kind_check check (kind in ('banner', 'enter', 'main', 'logo'));
