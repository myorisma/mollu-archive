-- raid_pictures: kind 'boss-portrait', the tall boss picture of the boss page's head card by boss key,
-- under bosses/portrait/ (lossy WebP) (spec 6.2, 11.1 "Boss page tall pictures").
alter table raid_pictures drop constraint raid_pictures_kind_check;
alter table raid_pictures
  add constraint raid_pictures_kind_check
    check (kind in ('multi-floor-raid', 'drill-enemy', 'timeattack-rule', 'arena-map', 'main-volume', 'treasure',
                    'boss-portrait'));
alter table raid_pictures drop constraint raid_pictures_key_check;
alter table raid_pictures
  add constraint raid_pictures_key_check check (
    storage_key is null or storage_key like (
      case kind
        when 'multi-floor-raid' then 'multi-floor-raids/'
        when 'drill-enemy' then 'enemies/drill/'
        when 'timeattack-rule' then 'ui/timeattack-rules/'
        when 'main-volume' then 'stories/main-volume/'
        when 'treasure' then 'events/treasure/'
        when 'boss-portrait' then 'bosses/portrait/'
        else 'ui/arena-maps/'
      end
    ) || name || '-%'
  );
