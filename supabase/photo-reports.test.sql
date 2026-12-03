-- Run on a throwaway db after the report migrations (see README). Rolls back.
begin;

do $$
#variable_conflict use_variable
declare
  organizer_id uuid := gen_random_uuid();
  other_organizer_id uuid := gen_random_uuid();
  admin_id uuid := gen_random_uuid();
  guest_auth uuid := gen_random_uuid();
  verified_auth uuid := gen_random_uuid();
  late_guest_auth uuid := gen_random_uuid();
  outsider_auth uuid := gen_random_uuid();
  event_id uuid;
  slug text;
  other_event_id uuid;
  other_slug text;
  guest_id uuid;
  verified_id uuid;
  late_guest_id uuid;
  other_participant_id uuid;
  photo_id uuid;
  anon_photo_id uuid;
  other_photo_id uuid;
  report_id uuid;
  second_id uuid;
  rec record;
  n bigint;
begin
  insert into auth.users(id, email) values
    (organizer_id, 'organizer@example.test'), (other_organizer_id, 'other@example.test'),
    (admin_id, 'admin@example.test'), (guest_auth, null), (verified_auth, 'verified@example.test'),
    (late_guest_auth, null), (outsider_auth, null);
  insert into public.staff_users(id, email, full_name, role) values
    (organizer_id, 'organizer@example.test', 'Organizer', 'organizer'),
    (other_organizer_id, 'other@example.test', 'Other organizer', 'organizer'),
    (admin_id, 'admin@example.test', 'Admin', 'admin');
  insert into public.events(organizer_id, name, location, start_at, end_at, photo_capacity)
    values (organizer_id, 'Event', 'Venue', now(), now() + interval '1 hour', 10)
    returning id, share_slug into event_id, slug;
  insert into public.events(organizer_id, name, location, start_at, end_at, photo_capacity)
    values (other_organizer_id, 'Other event', 'Venue', now(), now() + interval '1 hour', 10)
    returning id, share_slug into other_event_id, other_slug;

  select id into guest_id from public.join_event_guest(event_id, guest_auth, 'guest@example.test', 'Guest');
  select id into late_guest_id from public.join_event_guest(event_id, late_guest_auth, 'late@example.test', 'Late guest');
  insert into public.participants(event_id, auth_user_id, email, name)
    values (event_id, verified_auth, 'verified@example.test', 'Verified')
    returning id into verified_id;
  insert into public.participants(event_id, email, name)
    values (other_event_id, 'someone@example.test', 'Someone')
    returning id into other_participant_id;

  insert into public.photos(event_id, participant_id, storage_path)
    values (event_id, guest_id, 'test/one.jpg') returning id into photo_id;
  insert into public.photos(event_id, participant_id, storage_path, is_anonymous)
    values (event_id, guest_id, 'test/two.jpg', true) returning id into anon_photo_id;
  insert into public.photos(event_id, participant_id, storage_path)
    values (other_event_id, other_participant_id, 'test/three.jpg') returning id into other_photo_id;

  -- new reason works, report starts pending
  report_id := public.submit_photo_report(slug, photo_id, guest_auth, 'not_from_event', '  ');
  if not exists (
    select 1 from public.reports r join public.report_entries en on en.report_id = r.id
    where r.id = report_id and r.status = 'pending' and en.participant_id = guest_id
      and en.reason = 'not_from_event' and en.description is null
  ) then raise exception 'Guest report was not saved as pending with a blank description'; end if;

  -- no duplicate reports
  begin
    perform public.submit_photo_report(slug, photo_id, guest_auth, 'spam', null);
    raise exception 'Expected a duplicate report to fail';
  exception when others then
    if sqlerrm <> 'REPORT_ALREADY_SENT' then raise; end if;
  end;

  -- second reporter is added to the same report
  second_id := public.submit_photo_report(slug, photo_id, verified_auth, 'other', ' Blurry ');
  if second_id <> report_id then raise exception 'A second reporter created a second report'; end if;
  select count(*) into n from public.report_entries en where en.report_id = report_id;
  if n <> 2 then raise exception 'Expected two report entries, got %', n; end if;
  if not exists (select 1 from public.report_entries en where en.participant_id = verified_id and en.description = 'Blurry') then
    raise exception 'Description was not trimmed';
  end if;

  -- rejected requests
  begin
    perform public.submit_photo_report('no-such-event', photo_id, guest_auth, 'spam', null);
    raise exception 'Expected an unknown event to fail';
  exception when others then
    if sqlerrm <> 'REPORT_EVENT_NOT_FOUND' then raise; end if;
  end;
  begin
    perform public.submit_photo_report(slug, photo_id, outsider_auth, 'spam', null);
    raise exception 'Expected a non-participant to fail';
  exception when others then
    if sqlerrm <> 'REPORT_NOT_PARTICIPANT' then raise; end if;
  end;
  begin
    perform public.submit_photo_report(slug, other_photo_id, guest_auth, 'spam', null);
    raise exception 'Expected a photo from another event to fail';
  exception when others then
    if sqlerrm <> 'REPORT_PHOTO_NOT_FOUND' then raise; end if;
  end;
  begin
    perform public.submit_photo_report(slug, anon_photo_id, guest_auth, 'other', null);
    raise exception 'Expected other without a description to fail';
  exception when check_violation then null;
  end;

  -- organizers see their own events only, admins see all, no reporter info
  select * into rec from public.list_photo_reports(organizer_id);
  if rec.id <> report_id or rec.share_slug <> slug or rec.shared_by <> 'Guest' or jsonb_array_length(rec.entries) <> 2 then
    raise exception 'Organizer report list is wrong: %', rec;
  end if;
  if exists (
    select 1 from jsonb_array_elements(rec.entries) en
    where en ?| array['participant_id', 'name', 'email', 'auth_user_id']
       or (select count(*) from jsonb_object_keys(en)) <> 3
  ) then raise exception 'Report entries expose more than reason, description and time'; end if;
  select count(*) into n from public.list_photo_reports(other_organizer_id);
  if n <> 0 then raise exception 'Another organizer can see this report'; end if;
  select count(*) into n from public.list_photo_reports(admin_id);
  if n <> 1 then raise exception 'Admin should see 1 report, got %', n; end if;
  begin
    perform public.list_photo_reports(guest_auth);
    raise exception 'Expected a non-staff list to fail';
  exception when others then
    if sqlerrm <> 'REPORT_STAFF_REQUIRED' then raise; end if;
  end;

  -- anonymous sharer
  perform public.submit_photo_report(slug, anon_photo_id, verified_auth, 'spam', null);
  if (select r.shared_by from public.list_photo_reports(admin_id) r where r.photo_id = anon_photo_id) <> 'Anonymous' then
    raise exception 'Anonymous sharer was exposed';
  end if;

  -- review permissions + audit log
  begin
    perform public.review_photo_report(report_id, other_organizer_id, 'dismissed');
    raise exception 'Expected another organizer''s review to fail';
  exception when others then
    if sqlerrm <> 'REPORT_NOT_FOUND' then raise; end if;
  end;
  select * into rec from public.review_photo_report(report_id, organizer_id, 'dismissed');
  if rec.status <> 'dismissed' or rec.reviewed_by_role <> 'organizer' or rec.reviewed_at is null then
    raise exception 'Organizer dismissal is wrong: %', rec;
  end if;
  if not exists (
    select 1 from public.audit_logs a
    where a.staff_id = organizer_id and a.action = 'REPORT_DISMISSED' and a.entity_id = report_id
      and a.metadata ->> 'photo_id' = photo_id::text
  ) then raise exception 'Dismissal was not written to the audit log'; end if;

  -- new report reopens a kept photo
  perform public.submit_photo_report(slug, photo_id, late_guest_auth, 'inappropriate', null);
  if (select r.status from public.reports r where r.id = report_id) <> 'pending'
    or (select r.reviewed_by from public.reports r where r.id = report_id) is not null then
    raise exception 'New report did not reopen the dismissed report';
  end if;

  -- admin can review any event
  select * into rec from public.review_photo_report(report_id, admin_id, 'resolved');
  if rec.status <> 'resolved' or rec.reviewed_by_role <> 'admin' then
    raise exception 'Admin resolution is wrong: %', rec;
  end if;

  -- reopening clears the reviewer
  select * into rec from public.review_photo_report(report_id, admin_id, 'pending');
  if rec.status <> 'pending' or rec.reviewed_at is not null or rec.reviewed_by_role is not null then
    raise exception 'Reopening is wrong: %', rec;
  end if;

  -- deleting the photo cascades to the report
  delete from public.photos ph where ph.id = photo_id;
  if exists (select 1 from public.reports r where r.id = report_id)
    or exists (select 1 from public.report_entries en where en.report_id = report_id) then
    raise exception 'Deleting the photo left its report behind';
  end if;
end;
$$;

-- browser roles can't call these
do $$
begin
  if has_function_privilege('anon', 'public.submit_photo_report(text, uuid, uuid, public.report_reason, text)', 'execute')
    or has_function_privilege('authenticated', 'public.list_photo_reports(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.review_photo_report(uuid, uuid, public.report_status)', 'execute')
    or not has_function_privilege('service_role', 'public.review_photo_report(uuid, uuid, public.report_status)', 'execute') then
    raise exception 'Report function permissions are wrong';
  end if;
end;
$$;

rollback;
