# Login Error Fix - Comprehensive Solution

## Problem
You were getting a **500 error** with message: **"Authentication is temporarily unavailable"** when trying to log in participants.

## Root Causes Identified

1. **Migration Issue**: The original migration used `DISTINCT ON` incorrectly for data restoration, which could cause data corruption
2. **Function Logic Issue**: The `join_event_guest()` RPC function had an ON CONFLICT clause with the wrong constraint target
3. **Email Normalization**: The function wasn't normalizing emails consistently (lowercase + trim)
4. **Null Value Handling**: The temp table restoration wasn't checking for null values

## Fixes Applied

### Fix 1: Updated Migration (`20261208120100_revised_fix_participant_sessions_pk.sql`)

**Changes**:
1. Added proper NULL value filtering in temp table creation:
   ```sql
   where participant_id is not null 
     and event_id is not null 
     and auth_user_id is not null
   ```

2. Fixed data restoration to use correct ON CONFLICT:
   ```sql
   on conflict (participant_id) do nothing;
   ```
   (Instead of the ambiguous `on conflict do nothing`)

3. **Most Important**: Fixed the `join_event_guest()` function logic:

   ```sql
   -- Normalize email
   v_normalized_email := lower(btrim(p_email));
   
   -- Insert into participants with CONFLICT on (event_id, email)
   insert into public.participants(event_id, email, name)
   values (p_event_id, v_normalized_email, p_name)
   on conflict (event_id, email) 
   do update set name = coalesce(excluded.name, public.participants.name)
   returning * into participant;

   -- Insert into participant_sessions with CONFLICT on (participant_id)
   insert into public.participant_sessions(participant_id, event_id, auth_user_id, last_joined_at)
   values (participant.id, p_event_id, p_auth_user_id, now())
   on conflict (participant_id) 
   do update set auth_user_id = excluded.auth_user_id, last_joined_at = now();
   ```

**Key Fix**: Changed the participant_sessions ON CONFLICT from `(event_id, participant_id)` to `(participant_id)` because:
- `participant_id` is the PRIMARY KEY (guaranteed unique)
- `(event_id, participant_id)` is a UNIQUE constraint (not needed for PRIMARY KEY conflict)
- Using PRIMARY KEY for ON CONFLICT avoids constraint confusion

### Fix 2: Backend Code (`backend/src/authService.ts`)

The `currentUser()` function was already updated to:
```typescript
.order("last_joined_at", { ascending: false })
.limit(1)
.maybeSingle();
```

This safely retrieves the most recent session when multiple rows might exist.

### Fix 3: Deprecated Old Migration

Marked the old migration as deprecated with a note to use the revised version instead.

## What Changed

| Component | Issue | Fix |
|-----------|-------|-----|
| Data restoration | `DISTINCT ON` without proper order | Filter for non-null values, use simple INSERT |
| Email handling | No normalization in function | Added `lower(btrim(email))` |
| ON CONFLICT (participants) | Used email column only | Explicitly targets `(event_id, email)` |
| ON CONFLICT (sessions) | Ambiguous constraint | Changed to `(participant_id)` PRIMARY KEY |
| NULL handling | Temp table had null values | Added WHERE clause to filter nulls |

## Migration Steps

**If migration hasn't been applied yet:**
1. Use the corrected migration: `20261208120100_revised_fix_participant_sessions_pk.sql`
2. Run: `supabase db push`
3. Backend code is already fixed
4. Test login

**If old migration was already applied:**
1. In Supabase dashboard, rollback to before the migration
2. Clear any problematic data from participant_sessions
3. Apply the revised migration: `20261208120100_revised_fix_participant_sessions_pk.sql`
4. Restart backend
5. Test login

## Expected Result After Fix

✅ Participants can log in without "Authentication is temporarily unavailable" error
✅ Same email can join same event multiple times
✅ Multi-device login works
✅ Participant count is accurate
✅ Each login session is tracked with timestamp
✅ Email normalization prevents case sensitivity issues

## Testing Checklist

```
1. Clear browser cookies
2. Try logging in with email: "Test@Example.com" (mixed case)
3. Should normalize to "test@example.com"
4. Try logging in again - should reuse participant record
5. Try from different browser - should update session timestamp
6. Check participant count in analytics - should be accurate
```

## Files Modified

1. `supabase/migrations/20261208120000_fix_participant_sessions_pk.sql` - Marked as deprecated
2. `supabase/migrations/20261208120100_revised_fix_participant_sessions_pk.sql` - Corrected migration with all fixes
3. `backend/src/authService.ts` - Already has the query fix

## Technical Details

### Why These Changes Fix It

1. **Null filtering**: Prevents foreign key constraint violations when restoring data
2. **Email normalization**: Ensures consistent lookups and prevents duplicates from case variations
3. **Correct ON CONFLICT targets**: 
   - Participants: `(event_id, email)` - enforces one per email per event
   - Sessions: `(participant_id)` - enforces one session per participant
4. **Query ordering**: Ensures we get the most recent session when querying

### Data Integrity

After the fix:
- One participant record per email per event (enforced by UNIQUE constraint)
- One session record per participant per event (enforced by PRIMARY KEY)
- Email is normalized (lowercase, trimmed)
- auth_user_id is updated on re-login (not creating new records)
- Timestamps track login activity

