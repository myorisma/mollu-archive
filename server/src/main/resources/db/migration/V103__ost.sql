-- OST menu (spec 11.1 "OST menu", 11.2 MO2; plan 2026-12-26-ost-menu 8): the albums and groups of songs,
-- their tracks and YouTube videos, entered by hand through admin drafts, and the daily pick's rows. No
-- video title, picture or description is stored (spec 11.1); only the video ID and the facts typed in.

-- One draft: an album (a Korean and a Japanese album that match are one row, either name alone is a
-- lone album) or a group of songs (album false: no names, no links), under our own short name. A save
-- of the same name updates the row in place, so id and hidden stay. The links are per country:
-- Spotify, YouTube and the official 「모든 서비스」 page (plan answer 8), each optional.
create table ost_groups (
  id                   bigint        generated always as identity primary key,
  name                 varchar(40)   not null,
  album                boolean       not null,
  kr_name              varchar(200),
  jp_name              varchar(200),
  kr_spotify_url       varchar(500),
  kr_youtube_url       varchar(500),
  kr_all_services_url  varchar(500),
  jp_spotify_url       varchar(500),
  jp_youtube_url       varchar(500),
  jp_all_services_url  varchar(500),
  hidden               boolean       not null default false,
  saved_at             timestamptz   not null,
  constraint ost_groups_name_key unique (name),
  constraint ost_groups_name_check check (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint ost_groups_url_check check (
    coalesce(kr_spotify_url, 'https://') like 'https://%' and coalesce(kr_youtube_url, 'https://') like 'https://%'
    and coalesce(kr_all_services_url, 'https://') like 'https://%'
    and coalesce(jp_spotify_url, 'https://') like 'https://%' and coalesce(jp_youtube_url, 'https://') like 'https://%'
    and coalesce(jp_all_services_url, 'https://') like 'https://%'
  )
);
-- The jOOQ parser does not know num_nonnulls; the generated code loses nothing without the check.
/* [jooq ignore start] */
alter table ost_groups add constraint ost_groups_album_check check (
  case when album then kr_name is not null or jp_name is not null
  else num_nonnulls(kr_name, jp_name, kr_spotify_url, kr_youtube_url, kr_all_services_url,
                    jp_spotify_url, jp_youtube_url, jp_all_services_url) = 0
  end
);
/* [jooq ignore stop] */

-- A track in its group's list order (position 1..n); a save matches the stored tracks by position, so
-- a track keeps its id, its hidden mark and its daily rows. kr_number and jp_number: its number on the
-- Korean and the Japanese album, null where that album does not have it (a group of songs has
-- neither). student_id: the student of a character song.
create table ost_tracks (
  id           bigint        generated always as identity primary key,
  group_id     bigint        not null references ost_groups (id) on delete cascade,
  position     int           not null,
  title        varchar(200)  not null,
  other_title  varchar(200),
  artist       varchar(200),
  kr_number    int,
  jp_number    int,
  student_id   int           references students (id),
  hidden       boolean       not null default false,
  constraint ost_tracks_position_key unique (group_id, position),
  constraint ost_tracks_position_check check (position >= 1),
  constraint ost_tracks_number_check check (kr_number >= 1 and jp_number >= 1)
);
create index ost_tracks_student_id_idx on ost_tracks (student_id);

-- A YouTube video of a track, by its 11-character ID. channel: an official one or MO2, the one
-- unofficial channel allowed (spec 11.2). kind: the track itself or its 1-hour loop (never picked).
-- bgm: the lobby BGM's day or night video, one of each at most; the day one is official (spec 11.2).
-- plays_in_korea and checked_on: whether it played in Korea on the day it was checked by hand. A save
-- matches the stored videos of a track by youtube_id, so the hidden mark stays.
create table ost_videos (
  id              bigint       generated always as identity primary key,
  track_id        bigint       not null references ost_tracks (id) on delete cascade,
  youtube_id      varchar(11)  not null,
  channel         varchar(16)  not null,
  kind            varchar(16)  not null,
  bgm             varchar(8),
  plays_in_korea  boolean      not null,
  checked_on      date         not null,
  hidden          boolean      not null default false,
  constraint ost_videos_youtube_id_key unique (track_id, youtube_id),
  constraint ost_videos_youtube_id_check check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  constraint ost_videos_channel_check check (channel in ('official', 'mo2')),
  constraint ost_videos_kind_check check (kind in ('track', 'loop')),
  constraint ost_videos_bgm_check check (bgm in ('day', 'night')),
  constraint ost_videos_bgm_kind_check check (bgm is null or kind = 'track'),
  constraint ost_videos_bgm_day_check check (bgm is distinct from 'day' or channel = 'official')
);
create unique index ost_videos_bgm_key on ost_videos (bgm) where bgm is not null;

-- The daily pick (plan 6): one row per Korean date, the same for everyone. round counts the passes
-- through the pool. A track that leaves (a save that drops it, a group deleted) leaves its past rows
-- with no track.
create table ost_daily_picks (
  day       date    primary key,
  track_id  bigint  references ost_tracks (id) on delete set null,
  round     int     not null,
  constraint ost_daily_picks_round_check check (round >= 1)
);
create index ost_daily_picks_track_id_idx on ost_daily_picks (track_id);

-- All of MO2's videos hidden at once (plan 8): an operation_flags row with scope ''.
alter table operation_flags drop constraint operation_flags_flag_check;
alter table operation_flags add constraint operation_flags_flag_check
  check (flag in ('assets_taken_down', 'official_lines_hidden', 'ost_mo2_hidden'));
