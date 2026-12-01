-- Accounts (spec 6.2, 11.3). What is kept about a member is exactly this: display name, role,
-- join time, the accepted terms version and time, and the provider's subject. No email, no real
-- name, no provider profile, no IP address. Written through JPA (spec 9.1).

create table users (
  id                 bigint generated always as identity primary key,
  display_name       varchar(30) not null,             -- 1-30 code points after trim + NFC (Kotlin)
  role               varchar(16) not null,
  created_at         timestamptz not null,
  terms_version      int         not null,             -- terms of use + privacy policy, one number
  terms_agreed_at    timestamptz not null,
  write_suspended_at timestamptz,                      -- null = may write; set once suspension exists
  constraint users_role_check check (role in ('member', 'admin')),
  constraint users_terms_version_check check (terms_version >= 1)
);

create table user_identities (
  id         bigint generated always as identity primary key,
  user_id    bigint       not null references users (id) on delete cascade,
  provider   varchar(16)  not null,
  subject    varchar(255) not null,                    -- Google "sub": up to 255 case-sensitive ASCII
  created_at timestamptz  not null,
  constraint user_identities_provider_check check (provider in ('google', 'discord')),
  constraint user_identities_provider_subject_key unique (provider, subject),
  constraint user_identities_user_provider_key unique (user_id, provider)
);

-- One row with typed columns, not key-value rows. Sign-up starts closed (spec 3.1).
create table app_settings (
  id          smallint    primary key,
  signup_open boolean     not null,
  updated_at  timestamptz not null,
  constraint app_settings_one_row check (id = 1)
);
insert into app_settings (id, signup_open, updated_at) values (1, false, current_timestamp);

-- Spring Session JDBC 4.2.0 (org/springframework/session/jdbc/schema-postgresql.sql), lower case.
-- Only the framework writes here. principal_name = users.id as text. Attributes are JDK-serialized.
create table spring_session (
  primary_id            char(36) not null,
  session_id            char(36) not null,
  creation_time         bigint   not null,
  last_access_time      bigint   not null,
  max_inactive_interval int      not null,
  expiry_time           bigint   not null,
  principal_name        varchar(100),
  constraint spring_session_pk primary key (primary_id)
);
create unique index spring_session_ix1 on spring_session (session_id);
create index spring_session_ix2 on spring_session (expiry_time);
create index spring_session_ix3 on spring_session (principal_name);

create table spring_session_attributes (
  session_primary_id char(36)     not null,
  attribute_name     varchar(200) not null,
  attribute_bytes    bytea        not null,
  constraint spring_session_attributes_pk primary key (session_primary_id, attribute_name),
  constraint spring_session_attributes_fk foreign key (session_primary_id)
    references spring_session (primary_id) on delete cascade
);
