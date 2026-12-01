-- Step 4b: the students' upper-body (collection) and full-body (portrait) pictures. Like the face
-- icon's image_key and image_copied_from: the store key and the source address it was copied from,
-- written by the copy command only (copy-student-art); the import never touches them. The API does
-- not send these.
alter table students add column collection_key varchar(200);
alter table students add column collection_copied_from varchar(500);
alter table students add column portrait_key varchar(200);
alter table students add column portrait_copied_from varchar(500);
