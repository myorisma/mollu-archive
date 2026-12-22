-- The full-body picture's opaque bounding box (student detail: the frame fits the student's height).
-- portrait_box is {x, y, w, h, center_x} in picture pixels: the smallest rectangle around every
-- pixel whose alpha is above 24 (out of 255), and the horizontal mass center of those pixels (the
-- screen centers on it: on a wide picture it can sit far from the box middle). It belongs to the
-- stored portrait_key: the portrait copy writes both in one update, and fill-portrait-boxes fills a
-- missing one from the stored object. Null until computed, when the picture could not be decoded,
-- or when no pixel is opaque enough.
alter table students
  add column portrait_box smallint[];

/* [jooq ignore start] */
alter table students
  add constraint students_portrait_box_check check (
    portrait_box is null or (
      array_ndims(portrait_box) = 1
      and cardinality(portrait_box) = 5
      and num_nulls(variadic portrait_box) = 0
      and portrait_box[1] >= 0
      and portrait_box[2] >= 0
      and portrait_box[3] > 0
      and portrait_box[4] > 0
      and portrait_box[5] >= 0
    )
  );

-- A key cleared by hand (the takedown SQL in the operations guide) clears its box too. A new key
-- always comes with its own box from the copy.
create function students_portrait_box_follows_key() returns trigger
  language plpgsql as $$
begin
  if new.portrait_key is null then
    new.portrait_box := null;
  end if;
  return new;
end
$$;

create trigger students_portrait_box_follows_key
  before insert or update on students
  for each row execute function students_portrait_box_follows_key();
/* [jooq ignore stop] */
