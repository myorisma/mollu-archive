-- 쿠폰 (spec 6.2 `coupons`, `member_coupon_checks`; design standard 89): the coupons of Korean official
-- notices, entered by hand on /admin/schedule, and each member's own "등록했어요" mark.

-- A save replaces every coupon of the same source_url. code is stored as the notice writes it (case
-- kept) and is unique over all notices in any case (coupons_code_key). rewards: a list of
-- { item, amount, label? } (design standard 89.7), checked by the server. picture_key: the official
-- coupon picture, an asset key under coupons/picture/ (spec 11.1 "쿠폰 pictures"); picture_source_url:
-- the address the file was taken from.
create table coupons (
  id                  bigint        generated always as identity primary key,
  source_url          varchar(500)  not null,
  notice_date         date          not null,
  code                varchar(32)   not null,
  rewards             jsonb         not null,
  starts_at           timestamptz   not null,
  ends_at             timestamptz   not null,
  picture_key         varchar(200),
  picture_source_url  varchar(500),
  created_at          timestamptz   not null,
  constraint coupons_source_url_check check (source_url like 'https://%'),
  constraint coupons_period_check check (starts_at < ends_at),
  constraint coupons_rewards_check check (jsonb_typeof(rewards) = 'array'),
  constraint coupons_picture_key_check check (picture_key like 'coupons/picture/%'),
  constraint coupons_picture_source_url_check check (picture_source_url like 'https://%'),
  constraint coupons_picture_pair_check check ((picture_key is null) = (picture_source_url is null))
);
-- A code is one code in any case (AI pick): "ABC" and "abc" collide. The jOOQ parser cannot read an
-- expression index; the generated code loses nothing without it.
/* [jooq ignore start] */
create unique index coupons_code_key on coupons (lower(code));
/* [jooq ignore stop] */
-- The admin list and the replace go by notice; the public list by period.
create index coupons_source_url_idx on coupons (source_url);
create index coupons_ends_at_idx on coupons (ends_at);

-- Keyed by the code in lower case, not coupon ID, so a notice re-save keeps the mark; no foreign key
-- to coupons for the same reason. The server deletes a code's rows when a re-save drops the code and when its coupon is
-- deleted. Leaving deletes the member's rows.
create table member_coupon_checks (
  user_id     bigint       not null references users (id) on delete cascade,
  code        varchar(32)  not null,
  checked_at  timestamptz  not null,
  primary key (user_id, code)
);
-- The cleanup by code.
create index member_coupon_checks_code_idx on member_coupon_checks (code);
