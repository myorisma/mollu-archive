-- 미래시 cards (spec 6.2 and 11.1 v1.185, design standard 52).
--
-- time_attack_rules: per SchaleDB drill ID, the rules of its highest difficulty without the terrain
-- and armor rules, in SchaleDB order, as [{"name": Korean name, "icon": icon key}]. The base data
-- import makes the table follow SchaleDB's list each day; when the rule list cannot be read the rows
-- are kept. An empty list is a drill with no such rule.
create table time_attack_rules (
  time_attack_id int         primary key,
  rules          jsonb       not null,
  created_at     timestamptz not null,
  updated_at     timestamptz not null,
  constraint time_attack_rules_id_check check (time_attack_id > 0),
  constraint time_attack_rules_rules_check check (jsonb_typeof(rules) = 'array')
);

-- raid_pictures: the 미래시 card pictures that are not a boss's or an event's, one row per kind and
-- name. A person uploads them from the original asset archive (raid-pictures <kind>), then the fill
-- command finds each in the store and writes its row; the base data import never writes them. The
-- table starts empty.
--
-- kind and name:
--   'multi-floor-raid'  the 제약해제결전 boss by its PathName stem (set, chokmah, tiphareth), and
--                       'lobby-bg', the one background of every round; under multi-floor-raids/
--   'drill-enemy'       the drill's enemy picture by its dungeon type code; under enemies/drill/
--   'timeattack-rule'   a drill rule icon by its icon key; under ui/timeattack-rules/
--   'arena-map'         a 전술대항전 map by its key in lower case ('street_02'), 'obscured' and
--                       'contents_image_arena'; under
--                       ui/arena-maps/
-- storage_key: `{prefix}{name}-{first 12 hex digits of SHA-256}.{png|webp}`; null only on a row made
-- to take a picture down before it was filled. source_url and copied_from: 'upload'. taken_down:
-- taken down (spec 11.2); the API then sends no address and the fill never writes the row.
create table raid_pictures (
  kind        varchar(32)  not null,
  name        varchar(100) not null,
  storage_key varchar(200),
  source_url  varchar(500),
  copied_from varchar(500),
  taken_down  boolean      not null default false,
  created_at  timestamptz  not null,
  updated_at  timestamptz  not null,
  primary key (kind, name),
  constraint raid_pictures_kind_check
    check (kind in ('multi-floor-raid', 'drill-enemy', 'timeattack-rule', 'arena-map')),
  constraint raid_pictures_name_check check (name ~ '^[a-z0-9_-]{1,100}$'),
  constraint raid_pictures_key_check check (
    storage_key is null or storage_key like (
      case kind
        when 'multi-floor-raid' then 'multi-floor-raids/'
        when 'drill-enemy' then 'enemies/drill/'
        when 'timeattack-rule' then 'ui/timeattack-rules/'
        else 'ui/arena-maps/'
      end
    ) || name || '-%'
  )
);
