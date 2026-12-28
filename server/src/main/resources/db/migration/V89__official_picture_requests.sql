-- Official picture requests (official picture fetch plan, spec 11.1 "Official pictures: the standing OK").
-- The admin gives a picture address and the official page it is on; the web process only checks their
-- form and saves a row. The fetch step (fetch-official-pictures, no AWS role) takes a waiting row,
-- fetches and checks the file, leaves it and its WebP in the picture folder and marks the row fetched;
-- the upload step (upload-official-pictures, the asset role) checks both files again, uploads the WebP
-- and marks the row done with its key and the source's SHA-256. A refusal marks the row failed with a
-- reason from a fixed list (never a raw error text). Each step writes only its own columns.
--
-- kind: 'coupon' (coupons/picture/, no target), 'key_art' (events/key-art/, target the SchaleDB event
-- ID), 'main_chapter' (stories/main-chapter/, target the story picture name of story_pictures).
-- picture_host: the picture address's host, so a step can skip the hosts stopped below.
-- fetched_sha256, converted_sha256: what the fetch step wrote (source file and WebP); the upload step
-- computes both again and refuses a file that changed. sha256 and storage_key: written by the upload.
-- state 'fetching' with started_at: the fetch step records the attempt in its own short transaction before
-- it asks the host. A run killed halfway leaves the row so; a later run marks it failed ('interrupted'),
-- and nothing asks the host again by itself: the admin sends a new request (plan section 4).
-- requested_by: null once that account is gone; a finished request stays, as a fill's pin and the record
-- of its source page (plan section 5).
create table official_picture_requests (
  id               bigint generated always as identity primary key,
  kind             varchar(16)  not null,
  target           varchar(100),
  picture_url      varchar(500) not null,
  picture_host     varchar(253) not null,
  page_url         varchar(500) not null,
  state            varchar(16)  not null default 'waiting',
  reason           varchar(32),
  fetched_sha256   varchar(64),
  converted_sha256 varchar(64),
  sha256           varchar(64),
  storage_key      varchar(200),
  requested_by     bigint       references users (id) on delete set null,
  created_at       timestamptz  not null,
  started_at       timestamptz,
  fetched_at       timestamptz,
  finished_at      timestamptz,
  constraint official_picture_requests_kind_check check (kind in ('coupon', 'key_art', 'main_chapter')),
  constraint official_picture_requests_target_check check ((kind = 'coupon') = (target is null)),
  constraint official_picture_requests_state_check check (
    state in ('waiting', 'fetching', 'fetched', 'done', 'failed')
  ),
  constraint official_picture_requests_started_check check (state <> 'fetching' or started_at is not null),
  constraint official_picture_requests_fetched_check check (
    state <> 'fetched' or (fetched_sha256 is not null and converted_sha256 is not null)
  ),
  constraint official_picture_requests_reason_check check ((state = 'failed') = (reason is not null)),
  constraint official_picture_requests_url_check check (
    picture_url like 'https://%' and page_url like 'https://%'
  ),
  constraint official_picture_requests_done_check check (
    (state = 'done') = (storage_key is not null and sha256 is not null)
  )
);

create index official_picture_requests_waiting_idx on official_picture_requests (state, id);
create index official_picture_requests_target_idx on official_picture_requests (kind, target, id);

-- A host that answered 403 or 429: the fetch step leaves its requests waiting until a person clears the
-- row on the admin screen (plan section 4 "Rate"), and a restart does not forget it.
create table official_picture_host_stops (
  host       varchar(253) primary key,
  status     int          not null,
  stopped_at timestamptz  not null,
  constraint official_picture_host_stops_status_check check (status in (403, 429))
);
