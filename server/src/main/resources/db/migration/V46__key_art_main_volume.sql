-- The home's event key art and main story volume pictures (spec 6.2, 11.1 v1.207 and v1.209).
--
-- event_pictures: kind 'key_art', the event's key art from its official Korean notice, stored under
-- events/key-art/ (the prefix spells the kind with a hyphen), source_url the notice's address.
alter table event_pictures drop constraint event_pictures_kind_check;
alter table event_pictures
  add constraint event_pictures_kind_check check (kind in ('banner', 'enter', 'main', 'logo', 'key_art'));
alter table event_pictures drop constraint event_pictures_key_check;
alter table event_pictures
  add constraint event_pictures_key_check check (
    storage_key is null or storage_key like 'events/' || replace(kind, '_', '-') || '/' || event_id || '-%'
  );

-- raid_pictures: kind 'main-volume', a main story volume banner by our slug, under
-- stories/main-volume/ (lossless WebP).
alter table raid_pictures drop constraint raid_pictures_kind_check;
alter table raid_pictures
  add constraint raid_pictures_kind_check
    check (kind in ('multi-floor-raid', 'drill-enemy', 'timeattack-rule', 'arena-map', 'main-volume'));
alter table raid_pictures drop constraint raid_pictures_key_check;
alter table raid_pictures
  add constraint raid_pictures_key_check check (
    storage_key is null or storage_key like (
      case kind
        when 'multi-floor-raid' then 'multi-floor-raids/'
        when 'drill-enemy' then 'enemies/drill/'
        when 'timeattack-rule' then 'ui/timeattack-rules/'
        when 'main-volume' then 'stories/main-volume/'
        else 'ui/arena-maps/'
      end
    ) || name || '-%'
  );
