-- A main story prologue is chapter 0 (main story plan 3): its key art is named `...-c0`, such as
-- `kr-p2-prologue-c0`. Otherwise the name check of V61 is unchanged.
alter table story_pictures drop constraint story_pictures_name_check;
alter table story_pictures add constraint story_pictures_name_check check (
  name ~ '^(kr|jp)-p[1-9][0-9]{0,2}-[a-z0-9]+(-[a-z0-9]+)*-c(0|[1-9][0-9]{0,2})(-first|-second)?$'
);
