-- Comprehensive fix for participant_sessions table
-- Changes primary key from auth_user_id to participant_id for multi-device login
-- Properly handles both guest (email-based) and authenticated participants

begin;

-- Backup existing data
create temp table temp_participant_sessions_backup as
select auth_user_id, participant_id, event_id
from public.participant_sessions
where participant_id is not null 
  and event_id is not null 
  and auth_user_id is not null;

-- Drop the old table with wrong primary key
drop table public.participant_sessions;

-- Create new table with correct structure
create table public.participant_sessions (
  participant_id uuid primary key references public.participants(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  auth_user_id uuid references auth.users(id) on delete set null,
  last_joined_at timestamptz not null default now(),
  unique (event_id, participant_id),
  foreign key (participant_id, event_id) 
    references public.participants(id, event_id) on delete cascade
);

alter table public.participant_sessions enable row level security;

-- Indexes for common queries
create index idx_participant_sessions_event on public.participant_sessions(event_id);
create index idx_participant_sessions_auth_user on public.participant_sessions(auth_user_id);

-- Restore data from backup
insert into public.participant_sessions (participant_id, event_id, auth_user_id, last_joined_at)
select participant_id, event_id, auth_user_id, now()
from temp_participant_sessions_backup
on conflict (participant_id) do nothing;

-- Set permissions
revoke all on public.participant_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.participant_sessions to service_role;

-- Update join_event_guest function with correct upsert logic
create or replace function public.join_event_guest(p_event_id uuid, p_auth_user_id uuid, p_email text, p_name text)
returns public.participants
language plpgsql
as $$
declare
  participant public.participants;
  v_normalized_email text;
begin
  -- Normalize email for consistency
  v_normalized_email := lower(btrim(p_email));
  
  -- Upsert into participants table (one per email per event)
  -- Make sure we always provide auth_user_id even if updating existing
  insert into public.participants(event_id, email, name, auth_user_id)
  values (p_event_id, v_normalized_email, p_name, p_auth_user_id)
  on conflict (event_id, email) 
  do update set 
    name = coalesce(excluded.name, public.participants.name),
    auth_user_id = p_auth_user_id
  returning * into participant;

  -- Upsert into participant_sessions table (one per participant, track login session)
  insert into public.participant_sessions(participant_id, event_id, auth_user_id, last_joined_at)
  values (participant.id, p_event_id, p_auth_user_id, now())
  on conflict (participant_id) 
  do update set 
    auth_user_id = p_auth_user_id,
    last_joined_at = now();
  
  return participant;
end;
$$;

revoke execute on function public.join_event_guest(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.join_event_guest(uuid, uuid, text, text) to service_role;

commit;

