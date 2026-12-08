# Participant Session Implementation Analysis

## Current Implementation

### Where "Number of Participants" Comes From

**Yes, participant count is based on the `participants` table, NOT the `participant_sessions` table.**

From [`event_stats` view in `20261122150000_initial_schema.sql`](C:\Users\Lance\Documents\Github\Event-Photo-Sharing-Live-Gallery-App\supabase\migrations\20261122150000_initial_schema.sql):

```sql
create view public.event_stats as
select
  e.id as event_id, e.name, e.organizer_id, e.status, e.photo_capacity,
  (select count(*) from public.participants p where p.event_id = e.id) as participant_count,
  (select count(*) from public.photos ph where ph.event_id = e.id and ph.status <> 'removed') as photo_count
from public.events e;
```

**The participant count counts rows in the `participants` table** where `event_id` matches.

### Current Table Structure

#### `participants` table:
```
id (uuid, primary key)
event_id (uuid, foreign key to events)
auth_user_id (uuid, foreign key to auth.users)
name (text)
joined_at (timestamptz)
email (text, normalized)

Constraints:
- UNIQUE (event_id, auth_user_id) ← One per auth_user_id per event
- UNIQUE (event_id, email) ← One per email per event
```

#### `participant_sessions` table:
```
auth_user_id (uuid, primary key)
participant_id (uuid, foreign key to participants)
event_id (uuid)

Foreign key: (participant_id, event_id) references participants(id, event_id)
```

### How Login Currently Works

From [`join_event_guest` function in `20261128120000_unverified_participant_attendance.sql`](C:\Users\Lance\Documents\Github\Event-Photo-Sharing-Live-Gallery-App\supabase\migrations\20261128120000_unverified_participant_attendance.sql):

```plpgsql
create function public.join_event_guest(p_event_id uuid, p_auth_user_id uuid, p_email text, p_name text)
returns public.participants
language plpgsql as $$
declare
  participant public.participants;
begin
  insert into public.participants(event_id, email, name)
  values (p_event_id, p_email, p_name)
  on conflict (event_id, email) do update set email = excluded.email
  returning * into participant;

  insert into public.participant_sessions(auth_user_id, participant_id, event_id)
  values (p_auth_user_id, participant.id, p_event_id);
  return participant;
end;
$$;
```

**Key behavior:**
1. **Upserts into `participants`** using `(event_id, email)` as the conflict key
   - If same email joins the same event again, **the existing participant record is reused**
   - Only the email is updated (which doesn't change anyway)
   
2. **Inserts into `participant_sessions`** using the `participant.id`
   - **PROBLEM**: If the same email logs in again with a different auth_user_id, this will FAIL
   - The `auth_user_id` is the primary key, so only ONE auth_user_id can be linked per participant session
   - This is not idempotent for different auth sessions

---

## Your Proposed Implementation

### Proposal Summary
**"One email = one participant session record per event"**
- Same email logging in multiple times → reuse the same participant session record
- Accurate attendance tracking

### Analysis: Is This Valid? ✅ **YES, with clarifications**

Your proposal is **architecturally sound**, but there's a nuance:

#### Current State (Already Implemented):
- ✅ **One email per event = one participant record** (enforced by unique constraint)
- ❌ **One auth_user_id per participant session** (primary key constraint)
- ✅ **Reuses participant record** when same email joins again

#### What Your Proposal Adds:
- 🔄 **Handle the participant_sessions table idempotently**
  - When the same email logs in again (possibly with a different auth_user_id), reuse the existing participant_sessions record
  - OR delete the old session and insert a new one
  - OR don't create multiple participant_sessions rows at all

---

## Recommendations

### Option 1: **Change `participant_sessions` Primary Key** (Recommended)
**Current problem:** `auth_user_id` as primary key causes failures on re-login

**Solution:** Use `(participant_id)` as primary key instead of `auth_user_id`

```sql
-- Drop the old table
DROP TABLE participant_sessions;

-- Recreate with better key
CREATE TABLE public.participant_sessions (
  participant_id uuid primary key references public.participants(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  auth_user_id uuid not null references public.auth.users(id) on delete set null,
  last_joined_at timestamptz not null default now(),
  foreign key (participant_id, event_id) references public.participants(id, event_id) on delete cascade,
  unique (event_id, participant_id)
);

-- Update the join_event_guest function
CREATE OR REPLACE FUNCTION public.join_event_guest(...)
RETURNS public.participants AS $$
...
  INSERT INTO public.participant_sessions(participant_id, event_id, auth_user_id, last_joined_at)
  VALUES (participant.id, p_event_id, p_auth_user_id, now())
  ON CONFLICT (event_id, participant_id) 
  DO UPDATE SET auth_user_id = excluded.auth_user_id, last_joined_at = now();
...
$$;
```

**Advantages:**
- ✅ One participant session per event (via email)
- ✅ Idempotent—re-login updates the same record
- ✅ Tracks when participant last joined
- ✅ Accurate attendance count (one per event)

### Option 2: **Keep Current Design, Fix the Function**
If you want to keep `auth_user_id` as the primary key:

```plpgsql
INSERT INTO public.participant_sessions(auth_user_id, participant_id, event_id)
VALUES (p_auth_user_id, participant.id, p_event_id)
ON CONFLICT (auth_user_id) 
DO UPDATE SET participant_id = excluded.participant_id, event_id = excluded.event_id;
```

**Disadvantages:**
- ❌ Allows one auth_user_id to participate in multiple events (unclear intent)
- ❌ Doesn't directly enforce one per email per event
- ⚠️ Attendance would still be counted by participants table (not sessions)

### Option 3: **Eliminate `participant_sessions` Entirely**
If `participant_sessions` is only used for retrieval (not core logic):

```sql
DROP TABLE participant_sessions;
```

Then look up participants directly:
```sql
SELECT p.* FROM participants p 
WHERE p.event_id = $1 AND p.email = $2;
```

**Advantages:**
- ✅ Single source of truth (participants table)
- ✅ No redundancy
- ✅ Cleaner schema

**Disadvantages:**
- ❌ One extra join to get participant details during login

---

## Attendance Accuracy

**Current State:**
✅ Attendance is accurate because:
1. `participants` has unique constraint on `(event_id, email)`
2. Same email joining twice = same participant record
3. `event_stats.participant_count` = `COUNT(*) FROM participants` per event
4. If a participant uploads photos, they're counted once

**After Your Fix:**
✅ Attendance remains accurate with Options 1 or 3
⚠️ With Option 2, you'd need to track carefully

---

## Recommended Implementation Path

1. **Use Option 1** (change primary key)
2. **Update `join_event_guest` function** to use upsert on `(event_id, participant_id)`
3. **Add migration** to handle existing data
4. **Update any code reading `participant_sessions`** to use the new key

This ensures:
- ✅ One email = one participant per event
- ✅ One participant session per event
- ✅ Accurate attendance tracking
- ✅ Idempotent login (same email can log in multiple times safely)
- ✅ Can track when participant last logged in

