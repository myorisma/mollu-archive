-- The terms of use and the privacy policy were rewritten and start again at version 1. Every member
-- agreed to an earlier text, so all go to 0 and agree once to the new one at the next login
-- (version below mollu.auth.terms-version). 0 is that state only; new agreements are 1 or more.
alter table users drop constraint users_terms_version_check;
alter table users add constraint users_terms_version_check check (terms_version >= 0);
update users set terms_version = 0;
