-- Passkeys (spec 6.2, 3.2, 9.1). The table and column names are the ones Spring Security 7.2.0's
-- passkey storage module reads and writes (JdbcPublicKeyCredentialUserEntityRepository and
-- JdbcUserCredentialRepository; org/springframework/security/user-entities-schema.sql and
-- user-credentials-schema-postgres.sql), so they are not ours to rename.
--
-- user_entities.name holds the member number (users.id) as text: a passkey is tied to the member,
-- whichever social login made the session that registered it (spec 10, step 13, caution 4). There
-- is no foreign key to users, so leaving the service deletes these rows in code (spec 6.6).
create table user_entities (
  id           varchar(1000) not null,                 -- the random user handle, Base64URL
  name         varchar(100)  not null,                 -- users.id as text
  display_name varchar(200),
  primary key (id),
  -- The framework looks a member up by name and expects one row.
  constraint user_entities_name_key unique (name)
);

create table user_credentials (
  credential_id                varchar(1000) not null,
  user_entity_user_id          varchar(1000) not null,
  public_key                   bytea         not null,
  signature_count              bigint,
  uv_initialized               boolean,
  backup_eligible              boolean       not null,
  authenticator_transports     varchar(1000),
  public_key_credential_type   varchar(100),
  backup_state                 boolean       not null,
  attestation_object           bytea,
  attestation_client_data_json bytea,
  created                      timestamp,
  last_used                    timestamp,
  label                        varchar(1000) not null, -- the name the member gave it
  primary key (credential_id),
  -- Not in the framework's script: a credential belongs to a user entity, and goes with it.
  constraint user_credentials_user_entity_fk foreign key (user_entity_user_id)
    references user_entities (id) on delete cascade
);
create index user_credentials_user_entity_idx on user_credentials (user_entity_user_id);
