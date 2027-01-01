-- 접속 선물 (spec 4.1, 6.2 `login_gifts`; design standard 89.11, 105): a gift mailed for logging in
-- once in its period, with no code. Entered with the coupons of the same notice (/admin/coupons): one
-- gift per notice, and a save replaces the coupons and the gift of its source_url together. rewards
-- and the picture columns as coupons (V72), checked by the server; title is our own short words.
-- A picture key may be shared with a coupon (the keys are file hashes).
create table login_gifts (
  source_url          varchar(500)  primary key,
  notice_date         date          not null,
  title               varchar(40)   not null,
  rewards             jsonb         not null,
  starts_at           timestamptz   not null,
  ends_at             timestamptz   not null,
  picture_key         varchar(200),
  picture_source_url  varchar(500),
  created_at          timestamptz   not null,
  constraint login_gifts_source_url_check check (source_url like 'https://%'),
  constraint login_gifts_period_check check (starts_at < ends_at),
  constraint login_gifts_rewards_check check (jsonb_typeof(rewards) = 'array'),
  constraint login_gifts_picture_key_check check (picture_key like 'coupons/picture/%'),
  constraint login_gifts_picture_source_url_check check (picture_source_url like 'https://%'),
  constraint login_gifts_picture_pair_check check ((picture_key is null) = (picture_source_url is null))
);
-- The public list and the home go by period.
create index login_gifts_ends_at_idx on login_gifts (ends_at);
