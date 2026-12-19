-- 제안/문의 (spec 6.2 `inquiries`, 8, 11.3, 11.4, Step 11k; design standard 66). A member sends one
-- through the in-service form; only the sender and the admins read it. The admin marks it handled
-- (`received` 접수 → `handled` 처리 완료). The lengths and the address rules are checked in Kotlin
-- (body 0-2000 code points, url and from_path at most 500, reply_email at most 254). The rows go
-- with the member (withdrawal); the daily cleanup empties reply_email 30 days after handling and
-- deletes the row 1 year after handling.
-- - url: the related address; for a content_report the reported address on the service's host.
-- - report_reason: content_report only, the reasons of `reports`.
-- - from_path: the path and query of the page the member came from; empty when opened directly.
create table inquiries (
  id            bigint        generated always as identity primary key,
  user_id       bigint        not null references users (id) on delete cascade,
  kind          varchar(16)   not null,
  body          text          not null,
  url           varchar(500),
  report_reason varchar(16),
  from_path     varchar(500),
  reply_email   varchar(254),
  status        varchar(16)   not null,
  handler_id    bigint        references users (id) on delete set null,
  handled_at    timestamptz,
  created_at    timestamptz   not null,
  constraint inquiries_kind_check check (kind in (
    'suggestion', 'bug', 'data_error', 'content_report', 'rights', 'privacy', 'other')),
  constraint inquiries_status_check check (status in ('received', 'handled')),
  constraint inquiries_handled_check check ((status = 'received') = (handled_at is null)),
  constraint inquiries_report_check check (
    (kind = 'content_report') = (report_reason is not null) and (kind <> 'content_report' or url is not null)),
  constraint inquiries_reason_check check (
    report_reason is null or report_reason in ('content', 'picture', 'rights', 'spam', 'other'))
);
create index inquiries_user_created_idx on inquiries (user_id, created_at);
create index inquiries_status_idx on inquiries (status, created_at);
-- The repeat check: one 접수 content report per member per address (409 `alreadyReported`).
create unique index inquiries_open_report_key on inquiries (user_id, url)
  where kind = 'content_report' and status = 'received';
