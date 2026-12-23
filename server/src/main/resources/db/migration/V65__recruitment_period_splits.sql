-- 내 모집 기록, the automatic 청휘석 from 2026-11-10 11:00 KST (old-rule plan 5.5, 5.7).
--
-- For a period from then on the three pull columns of recruitment_records mean: gem_pulls the rest
-- (total − 다른 티켓 − 무료, not 청휘석), ticket_pulls the 다른 티켓 pulls (no mileage ticket),
-- free_pulls the free pulls. Their sum stays the total. The 청휘석 is computed per period at read
-- time. Before then they keep the typed 청휘석, ticket and free pulls. V66 moves the existing rows.

-- The member's own split of one period from the rule change on, used over the computed one. It need
-- not add up to the period's recorded pulls (a warning only, plan 5.7 P1). It goes with the member,
-- the period, the member's last record of the period, or a banner correction that empties it.
create table recruitment_period_splits (
  user_id      bigint      not null references users (id) on delete cascade,
  period_id    bigint      not null references recruitment_periods (id) on delete cascade,
  gem_pulls    int         not null,
  ticket_pulls int         not null,
  free_pulls   int         not null,
  created_at   timestamptz not null,
  updated_at   timestamptz not null,
  primary key (user_id, period_id),
  constraint recruitment_period_splits_pulls_check check (
    gem_pulls between 0 and 99999 and ticket_pulls between 0 and 99999 and free_pulls between 0 and 99999)
);

-- Deleting a period checks these.
create index recruitment_period_splits_period_idx on recruitment_period_splits (period_id);
