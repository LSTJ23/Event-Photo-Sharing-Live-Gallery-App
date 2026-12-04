-- Removes everything supabase/seed.sql created (every id starting with 5eed).
-- Also removes events made in the app by the dummy staff accounts, and the
-- audit log entries they wrote. Real accounts and their events are untouched.
-- `npm run seed:clean` in backend/ runs this and also deletes the seed photo files.
begin;

delete from public.audit_logs where staff_id::text like '5eed%';
delete from public.events where id::text like '5eed%' or organizer_id::text like '5eed%';
delete from public.staff_users where id::text like '5eed%';
delete from auth.identities where user_id::text like '5eed%';
delete from auth.users where id::text like '5eed%';

commit;
