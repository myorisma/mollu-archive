-- The moderation action log (spec 6.2 `moderation_actions`, 11.4; card pictures plan PR 7). One row
-- per admin action, kept after its target is gone, so no foreign key is set on the target: the
-- target's kind and ID, and the text that names it then (for a tactic, its public ID and title; for
-- a member, the display name). admin_id is set null when the admin's account is deleted.
--
-- First writer, 그림 지우기 (Step 14b): target the found picture's tactic, or none for a picture not
-- yet attached (text "(첨부 전 그림)"); action 'removeCardPicture'; reason "family {n}".
create table moderation_actions (
  id          bigint       generated always as identity primary key,
  admin_id    bigint       references users (id) on delete set null,
  target_kind varchar(16),
  target_id   bigint,
  target_text text         not null,
  action      varchar(32)  not null,
  reason      text         not null,
  created_at  timestamptz  not null,
  constraint moderation_actions_target_check check (target_kind in ('tactic', 'member')
    and target_id is not null or target_kind is null and target_id is null)
);
create index moderation_actions_created_at_idx on moderation_actions (created_at);
