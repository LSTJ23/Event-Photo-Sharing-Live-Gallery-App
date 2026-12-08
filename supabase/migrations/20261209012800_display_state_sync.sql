-- Display state sync: tracks the currently displayed photo for each event.
-- Used by the presenter view to broadcast to participant galleries.
begin;

create table public.display_state (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references public.events(id) on delete cascade,
  current_photo_id uuid references public.photos(id) on delete set null,
  view text not null default 'slideshow' check (view in ('slideshow', 'grid')),
  playing boolean not null default true,
  interval_ms integer not null default 6000 check (interval_ms > 0),
  updated_at timestamptz not null default now()
);

create index idx_display_state_event on public.display_state(event_id);

-- Enable realtime for display_state
alter table public.display_state enable row level security;

-- Policy: anyone can read display state for public events
-- (participants can see what's currently being displayed)
create policy "anyone_can_read_display_state" on public.display_state
  for select
  using (true);

-- Policy: organizers of an event can update its display state
create policy "organizers_can_update_display_state" on public.display_state
  for update
  using (
    event_id in (
      select id from public.events
      where organizer_id = auth.uid()
    )
  );

-- Policy: organizers can insert display state
create policy "organizers_can_insert_display_state" on public.display_state
  for insert
  with check (
    event_id in (
      select id from public.events
      where organizer_id = auth.uid()
    )
  );

commit;
