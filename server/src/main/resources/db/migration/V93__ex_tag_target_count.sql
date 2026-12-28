-- How many students the player picks with one EX step tag (spec 6.2 "Number of targets", 6.3
-- "Second target of an EX block"): 1, or 2 where a tactic's `ex` block may also have a
-- `secondTarget`. The import writes it only when it applies a file entry for the first time, so
-- the tag that already exists is set here.
alter table student_ex_tags
  add column target_count smallint not null default 1,
  add constraint student_ex_tags_target_count_check check (target_count in (1, 2));

update student_ex_tags set target_count = 2 where file_key = 'ibuki-swimsuit-aim';
