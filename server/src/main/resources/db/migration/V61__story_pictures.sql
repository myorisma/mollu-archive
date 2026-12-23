-- Story pictures (spec 6.2 `story_pictures`, 11.1 "Main story chapter key art"). One row per name and
-- kind. A person uploads the pictures from a local folder (story-pictures main_chapter), then the fill
-- (fill-story-main-chapter) finds them in the store and writes these rows. The import never writes
-- them. The table starts empty.
--
-- name: `<region>-p<part>-<volume slug>-c<chapter>[-first|-second]`, lower case, such as
-- `kr-p2-vol2-odysseia-c1-first`.
-- kind: 'main_chapter', a main story chapter's key art from its official notice.
-- storage_key: `stories/main-chapter/{name}-{first 12 hex digits of the uploaded file's SHA-256}.webp`;
-- null only on a row made to take a picture down before it was filled.
-- source_url: the official notice's address. taken_down: this picture was taken down (spec 11.2);
-- the API then sends no address and the fill never writes the row.
create table story_pictures (
  name        varchar(100) not null,
  kind        varchar(16)  not null,
  storage_key varchar(200),
  source_url  varchar(500),
  taken_down  boolean      not null default false,
  created_at  timestamptz  not null,
  updated_at  timestamptz  not null,
  primary key (name, kind),
  constraint story_pictures_kind_check check (kind in ('main_chapter')),
  constraint story_pictures_name_check check (
    name ~ '^(kr|jp)-p[1-9][0-9]{0,2}-[a-z0-9]+(-[a-z0-9]+)*-c[1-9][0-9]{0,2}(-first|-second)?$'
  ),
  constraint story_pictures_key_check check (
    storage_key is null or storage_key like 'stories/main-chapter/' || name || '-%'
  )
);
