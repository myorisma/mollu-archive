-- The party growth table (spec 6.2, 6.5): whether a student has a unique item (애용품), and the
-- other form of a student with two forms.
--
-- has_unique_item: the import sets it from SchaleDB `Gear` (not empty, and released in Japan).
-- A tactic may give `uniqueItemTier` only to a student that has one (spec 6.5); the screen switches
-- the column off for the others.
--
-- linked_student_id: SchaleDB `LinkedCharacterId`, the student ID of the other form (Hoshino armed
-- 10098 and 10099). The two forms count as one student in the composition rules (spec 6.5). The
-- import keeps it only when that student exists. No foreign key: the import writes the students one
-- by one, and a student is never deleted (a row missing from the source is only marked).
alter table students add column has_unique_item boolean not null default false;
alter table students add column linked_student_id int;
alter table students add constraint students_linked_student_check check (linked_student_id <> id);
