-- Student birthdays for the home's 이번 달 생일 (spec 6.2, home plan 4). Read from SchaleDB
-- `BirthDay` "M/D"; an odd value is stored as none and the student still imports. Both set or both
-- empty; whether the day exists in the month (2/30) is checked in Kotlin.
alter table students
  add column birth_month smallint,
  add column birth_day   smallint,
  add constraint students_birthday_check check (
    (birth_month is null and birth_day is null)
    or (birth_month between 1 and 12 and birth_day between 1 and 31)
  );
