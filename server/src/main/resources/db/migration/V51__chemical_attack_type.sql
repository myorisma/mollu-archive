-- 분해 (SchaleDB `Chemical`) joins the attack types of students and bosses (spec 5, v1.225).
alter table students drop constraint students_attack_check;
alter table students add constraint students_attack_check
  check (attack_type in ('explosion', 'pierce', 'mystic', 'sonic', 'chemical'));
alter table bosses drop constraint bosses_attack_type_check;
alter table bosses add constraint bosses_attack_type_check
  check (attack_type in ('normal', 'explosion', 'pierce', 'mystic', 'sonic', 'chemical'));
alter table bosses drop constraint bosses_attack_type_insane_check;
alter table bosses add constraint bosses_attack_type_insane_check
  check (attack_type_insane in ('normal', 'explosion', 'pierce', 'mystic', 'sonic', 'chemical'));
