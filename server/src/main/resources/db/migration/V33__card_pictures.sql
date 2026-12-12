-- Card pictures (spec 6.2 `card_pictures`, 6.3, 6.6; card pictures plan 3.2). One row per uploaded
-- or copied picture. The tactic document holds only the ID (`picture: { "id": "p_…" }`); the keys,
-- size and state are read from here.
--
-- id: `p_` and 16 random hex digits. storage_key and thumb_key: `user/card-pictures/<32 random hex>`
-- and `user/card-pictures/thumb/<same>`, with the extension of the stored format; no member ID,
-- tactic ID or file name. content_sha256: of the stored large picture (finds copies for a
-- takedown). source_picture_id: for a copy, the first upload of its family; no foreign key, so the
-- family stays findable after the source row is purged.
-- tactic_id and owner_id are set null when the tactic or the member is deleted (spec 6.6): the
-- delete marks the rows removed first, and the rows stay 30 days without personal data.
-- state: 'pending' (uploaded, not in a saved document yet), 'attached', 'removed'.
-- stored_at: when the files reached the asset store; null until then.
create table card_pictures (
  id                varchar(18)  not null primary key,
  tactic_id         bigint       references tactics (id) on delete set null,
  owner_id          bigint       references users (id) on delete set null,
  storage_key       varchar(200) not null,
  thumb_key         varchar(200) not null,
  content_sha256    varchar(64)  not null,
  source_picture_id varchar(18),
  width             int          not null,
  height            int          not null,
  bytes             int          not null,
  state             varchar(16)  not null,
  removed_reason    varchar(16),
  stored_at         timestamptz,
  created_at        timestamptz  not null,
  attached_at       timestamptz,
  removed_at        timestamptz,
  constraint card_pictures_storage_key_key unique (storage_key),
  constraint card_pictures_thumb_key_key unique (thumb_key),
  constraint card_pictures_storage_key_check check (storage_key like 'user/card-pictures/%'
    and storage_key not like 'user/card-pictures/thumb/%'),
  constraint card_pictures_thumb_key_check check (thumb_key like 'user/card-pictures/thumb/%'),
  constraint card_pictures_size_check check (width between 1 and 1600 and height between 1 and 1600
    and bytes > 0),
  constraint card_pictures_state_check check (state in ('pending', 'attached', 'removed')),
  constraint card_pictures_removed_reason_check check (removed_reason in ('orphan', 'deleted', 'admin')),
  constraint card_pictures_removed_check check ((state = 'removed') = (removed_reason is not null)
    and (state = 'removed') = (removed_at is not null)),
  constraint card_pictures_attached_check check (state <> 'attached' or attached_at is not null)
);
create index card_pictures_tactic_id_idx on card_pictures (tactic_id);
create index card_pictures_owner_id_idx on card_pictures (owner_id);
create index card_pictures_source_picture_id_idx on card_pictures (source_picture_id);
create index card_pictures_content_sha256_idx on card_pictures (content_sha256);

-- The ID and hash shapes as regular expressions. jOOQ's parser does not read `~`, and the generated
-- code loses nothing without these checks.
/* [jooq ignore start] */
alter table card_pictures
  add constraint card_pictures_id_check check (id ~ '^p_[0-9a-f]{16}$'),
  add constraint card_pictures_source_picture_id_check check (source_picture_id ~ '^p_[0-9a-f]{16}$'),
  add constraint card_pictures_sha256_check check (content_sha256 ~ '^[0-9a-f]{64}$');
/* [jooq ignore stop] */
