-- Step 11e: the boss banners (spec 6.2 `bosses`, 10 step 11e, 11.1). One picture per boss, uploaded
-- from a local folder (boss-banners) into bosses/banner/; fill-boss-banners then finds it in the
-- store and writes these columns. The import never writes them.
--
-- banner_key: the asset store key, `bosses/banner/{key}-{first 12 hex digits of SHA-256}.png`, null
-- until filled (the screen shows the name alone). banner_source_url: 'upload' once filled.
-- banner_copied_from: the source the current key came from ('upload'). banner_taken_down: this
-- boss's banner was taken down (spec 11.2); GET /bosses then sends no address and the fill never
-- writes the row. The takedown flag of operation_flags covers a whole prefix too.
alter table bosses
  add column banner_key         varchar(200),
  add column banner_source_url  varchar(500),
  add column banner_copied_from varchar(500),
  add column banner_taken_down  boolean not null default false,
  add constraint bosses_banner_key_check check (banner_key is null or banner_key like 'bosses/banner/%');
