-- 닉네임 초기화 (spec 11.4): when the admin last reset the member's display name. Null = no notice
-- waits; cleared when the member renames or closes the notice.
alter table users add column display_name_reset_at timestamptz;
