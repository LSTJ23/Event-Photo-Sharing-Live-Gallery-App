-- Photo report functions, callable by service_role only.
begin;

-- one report per photo, one entry per participant; reopens a reviewed report
create function public.submit_photo_report(
  p_share_slug text,
  p_photo_id uuid,
  p_auth_user_id uuid,
  p_reason public.report_reason,
  p_description text
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_participant_id uuid;
  v_report_id uuid;
begin
  select e.id into v_event_id from public.events e where e.share_slug = p_share_slug;
  if v_event_id is null then
    raise exception 'REPORT_EVENT_NOT_FOUND';
  end if;

  -- guests via participant_sessions, verified participants via auth_user_id
  select s.participant_id into v_participant_id from public.participant_sessions s
    where s.auth_user_id = p_auth_user_id and s.event_id = v_event_id;
  if v_participant_id is null then
    select p.id into v_participant_id from public.participants p
      where p.auth_user_id = p_auth_user_id and p.event_id = v_event_id;
  end if;
  if v_participant_id is null then
    raise exception 'REPORT_NOT_PARTICIPANT';
  end if;

  -- lock the photo so it can't be deleted mid-report
  perform 1 from public.photos ph
    where ph.id = p_photo_id and ph.event_id = v_event_id and ph.status <> 'removed'
    for update;
  if not found then
    raise exception 'REPORT_PHOTO_NOT_FOUND';
  end if;

  if exists (
    select 1 from public.report_entries en
    join public.reports r on r.id = en.report_id
    where r.photo_id = p_photo_id and en.participant_id = v_participant_id
  ) then
    raise exception 'REPORT_ALREADY_SENT';
  end if;

  insert into public.reports(photo_id, event_id)
    values (p_photo_id, v_event_id)
  on conflict (photo_id) do update
    set status = 'pending', reviewed_by = null, reviewed_at = null, resolution_note = null
  returning id into v_report_id;

  insert into public.report_entries(report_id, participant_id, event_id, reason, description)
    values (v_report_id, v_participant_id, v_event_id, p_reason, nullif(btrim(p_description), ''));
  return v_report_id;
exception
  -- duplicate sent at the same time
  when unique_violation then
    raise exception 'REPORT_ALREADY_SENT';
end;
$$;

-- admins get every event, organizers only their own; no reporter info
create function public.list_photo_reports(p_staff_id uuid)
returns table (
  id uuid,
  event_id uuid,
  share_slug text,
  event_name text,
  photo_id uuid,
  status public.report_status,
  created_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by_role public.user_role,
  shared_by text,
  entries jsonb
)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_role public.user_role;
begin
  select s.role into v_role from public.staff_users s where s.id = p_staff_id and s.is_active;
  if v_role is null then
    raise exception 'REPORT_STAFF_REQUIRED';
  end if;

  return query
  select
    r.id, r.event_id, e.share_slug, e.name, r.photo_id, r.status, r.created_at, r.reviewed_at,
    reviewer.role,
    case when ph.is_anonymous then 'Anonymous' else p.name end,
    coalesce((
      select jsonb_agg(
        jsonb_build_object('reason', en.reason, 'description', en.description, 'created_at', en.created_at)
        order by en.created_at desc
      )
      from public.report_entries en where en.report_id = r.id
    ), '[]'::jsonb)
  from public.reports r
  join public.events e on e.id = r.event_id
  join public.photos ph on ph.id = r.photo_id
  join public.participants p on p.id = ph.participant_id and p.event_id = ph.event_id
  left join public.staff_users reviewer on reviewer.id = r.reviewed_by
  where v_role = 'admin' or e.organizer_id = p_staff_id
  order by r.created_at desc;
end;
$$;

-- dismissed = kept, resolved = deleted, pending = reopened. logged to audit_logs
create function public.review_photo_report(
  p_report_id uuid,
  p_staff_id uuid,
  p_status public.report_status
)
returns table (
  id uuid,
  status public.report_status,
  reviewed_at timestamptz,
  reviewed_by_role public.user_role
)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_role public.user_role;
  v_report public.reports;
begin
  select s.role into v_role from public.staff_users s where s.id = p_staff_id and s.is_active;
  if v_role is null then
    raise exception 'REPORT_STAFF_REQUIRED';
  end if;

  update public.reports r
    set status = p_status,
        reviewed_by = case when p_status = 'pending' then null else p_staff_id end,
        reviewed_at = case when p_status = 'pending' then null else now() end
  from public.events e
  where r.id = p_report_id
    and e.id = r.event_id
    and (v_role = 'admin' or e.organizer_id = p_staff_id)
  returning r.* into v_report;
  if not found then
    raise exception 'REPORT_NOT_FOUND';
  end if;

  insert into public.audit_logs(staff_id, action, entity_type, entity_id, metadata)
    values (p_staff_id, 'REPORT_' || upper(p_status::text), 'report', v_report.id,
      jsonb_build_object('event_id', v_report.event_id, 'photo_id', v_report.photo_id));

  return query select v_report.id, v_report.status, v_report.reviewed_at,
    case when p_status = 'pending' then null else v_role end;
end;
$$;

revoke execute on function public.submit_photo_report(text, uuid, uuid, public.report_reason, text)
  from public, anon, authenticated;
revoke execute on function public.list_photo_reports(uuid) from public, anon, authenticated;
revoke execute on function public.review_photo_report(uuid, uuid, public.report_status)
  from public, anon, authenticated;
grant execute on function public.submit_photo_report(text, uuid, uuid, public.report_reason, text) to service_role;
grant execute on function public.list_photo_reports(uuid) to service_role;
grant execute on function public.review_photo_report(uuid, uuid, public.report_status) to service_role;

commit;
