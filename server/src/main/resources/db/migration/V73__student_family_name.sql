-- A student's family name (spec 6.2, SchaleDB `FamilyName` from the Korean students file): shown
-- only on the student detail's heading. Empty for a student without one, and until the next import.
alter table students add column family_name varchar(100);
