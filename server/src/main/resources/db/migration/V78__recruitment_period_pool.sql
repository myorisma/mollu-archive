-- 리콜렉트 and 앙코르 runs (spec 5; recruitment record plan 3.1): each run is its own period through a
-- pool key, so its 모집 포인트 and 교환 choices never join the banners of the same times.
-- - pool: 'main' the usual pool of the banners open together; 'recollect' a 리콜렉트 run;
--   'encore' an 앙코르 run.
alter table recruitment_periods add column pool varchar(20) not null default 'main';
alter table recruitment_periods
  add constraint recruitment_periods_pool_check check (pool in ('main', 'recollect', 'encore'));
alter table recruitment_periods drop constraint recruitment_periods_time_key;
alter table recruitment_periods
  add constraint recruitment_periods_time_key unique (starts_at, ends_at, pool);
