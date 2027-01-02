-- 조력자 찾기 A1 (spec 6.2, plan 2026-12-22 5.1 and 14): the member's game profile per server, and
-- the 프로필 공개 switch. Owner-only until the board shows them (plan section 4).
create table member_game_profiles (
  user_id         bigint not null references users (id) on delete cascade,
  -- The tactics' server codes.
  server          varchar(2) not null check (server in ('kr', 'jp')),
  -- Stored as users.friend_code was (trimmed, no spaces, upper case). V35's looser range: codes
  -- saved under it are copied as they are; new saves are checked in the server.
  friend_code     varchar(12) check (friend_code ~ '^[A-Z]{6,12}$'),
  -- 1 to 20 characters (code points), checked in the server.
  ingame_nickname varchar(20),
  -- null: not said yet.
  auto_accept     boolean,
  updated_at      timestamptz not null,
  primary key (user_id, server),
  -- A profile with nothing in it is deleted, not kept.
  check (friend_code is not null or ingame_nickname is not null or auto_accept is not null)
);

alter table users add column profile_public boolean not null default false;

-- The one friend code so far is the Korean server's. users.friend_code stays one release, so the
-- release before this one still runs on the same database; a later migration drops it.
insert into member_game_profiles (user_id, server, friend_code, updated_at)
select id, 'kr', friend_code, now() from users where friend_code is not null;
