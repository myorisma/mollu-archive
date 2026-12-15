-- Reports (spec 6.2 `reports`, 6.6, 11.4; gates plan P4). A member reports a tactic they can read
-- with a reason and an optional note; the admin hides the tactic (every pending report of it becomes
-- `hidden`) or dismisses them (`rejected`). The reasons and the note's rules are the user's
-- (2026-12-15); the note's length (1-500 code points after trim, required for `other`) is checked
-- in Kotlin. The reports go with the tactic; a reporter who leaves leaves the report (S5).
create table reports (
  id          bigint       generated always as identity primary key,
  tactic_id   bigint       not null references tactics (id) on delete cascade,
  reporter_id bigint       references users (id) on delete set null,
  reason      varchar(16)  not null,
  note        text,
  status      varchar(16)  not null,
  handler_id  bigint       references users (id) on delete set null,
  handled_at  timestamptz,
  created_at  timestamptz  not null,
  constraint reports_reason_check check (reason in ('content', 'picture', 'rights', 'spam', 'other')),
  constraint reports_status_check check (status in ('pending', 'hidden', 'rejected')),
  constraint reports_handled_check check ((status = 'pending') = (handled_at is null)),
  constraint reports_other_note_check check (reason <> 'other' or note is not null)
);
-- One pending report per member per tactic (409 `alreadyReported`).
create unique index reports_pending_key on reports (tactic_id, reporter_id) where status = 'pending';
create index reports_status_created_idx on reports (status, created_at);
