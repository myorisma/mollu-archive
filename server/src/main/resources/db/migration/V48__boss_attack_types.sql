-- The boss's attack type (spec 5 "공격 타입 (boss)", 6.2): SchaleDB `BulletType` below Insane and
-- `BulletTypeInsane` from Insane up. Null when the source has none (a boss entered by hand); the
-- screens then show no attack type. The next import fills them.
alter table bosses add column attack_type varchar(16);
alter table bosses add column attack_type_insane varchar(16);
alter table bosses add constraint bosses_attack_type_check
  check (attack_type in ('normal', 'explosion', 'pierce', 'mystic', 'sonic'));
alter table bosses add constraint bosses_attack_type_insane_check
  check (attack_type_insane in ('normal', 'explosion', 'pierce', 'mystic', 'sonic'));
