-- Add RPC function to get hourly photo counts for an event
-- Used by the organizer analytics to show photos per hour chart

begin;

create or replace function public.event_hourly_photo_counts(p_event_id uuid)
returns table (hour timestamptz, photo_count bigint)
language sql
stable
as $$
  select
    date_trunc('hour', p.uploaded_at) as hour,
    count(*) as photo_count
  from public.photos p
  where p.event_id = p_event_id
    and p.status <> 'removed'
  group by date_trunc('hour', p.uploaded_at)
  order by hour asc;
$$;

revoke execute on function public.event_hourly_photo_counts(uuid) from public, anon, authenticated;
grant execute on function public.event_hourly_photo_counts(uuid) to service_role;

commit;
