-- Fix participant_sessions primary key to enable multi-device login
-- Changes PK from auth_user_id to participant_id for idempotent behavior
-- Tracks last_joined_at timestamp when participants re-login

begin;

-- Backup existing data if any exists
create temp table temp_participant_sessions as
select * from public.participant_sessions
where participant_id is not null and event_id is not null and auth_user_id is not null;

-- Drop the old table with its constraints
drop table public.participant_sessions;

-- Create new table with participant_id as PK
create table public.participant_sessions (
  participant_id uuid primary key references public.participants(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete set null,
  last_joined_at timestamptz not null default now(),
  unique (event_id, participant_id),
  foreign key (participant_id, event_id) 
    references public.participants(id, event_id) on delete cascade
);

alter table public.participant_sessions enable row level security;

-- Indexes for common queries
create index idx_participant_sessions_event on public.participant_sessions(event_id);
create index idx_participant_sessions_auth_user on public.participant_sessions(auth_user_id);

-- Restore data from temp table - only insert if temp table has data
insert into public.participant_sessions (participant_id, event_id, auth_user_id, last_joined_at)
select participant_id, event_id, auth_user_id, now()
from temp_participant_sessions
on conflict (participant_id) do nothing;

-- Set permissions
revoke all on public.participant_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.participant_sessions to service_role;

-- Update join_event_guest function to use upsert pattern
-- This function inserts or updates participants and their sessions
create or replace function public.join_event_guest(p_event_id uuid, p_auth_user_id uuid, p_email text, p_name text)
returns public.participants
language plpgsql
as $$
declare
  participant public.participants;
  v_normalized_email text;
begin
  -- Normalize email
  v_normalized_email := lower(btrim(p_email));
  
  -- Upsert into participants table
  insert into public.participants(event_id, email, name)
  values (p_event_id, v_normalized_email, p_name)
  on conflict (event_id, email) 
  do update set name = coalesce(excluded.name, public.participants.name)
  returning * into participant;

  -- Upsert into participant_sessions table
  insert into public.participant_sessions(participant_id, event_id, auth_user_id, last_joined_at)
  values (participant.id, p_event_id, p_auth_user_id, now())
  on conflict (participant_id) 
  do update set auth_user_id = excluded.auth_user_id, last_joined_at = now();
  
  return participant;
end;
$$;

revoke execute on function public.join_event_guest(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.join_event_guest(uuid, uuid, text, text) to service_role;

commit;
