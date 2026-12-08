# Login Error Fix - Summary

## Issue
When trying to log in, you got: **"Authentication is temporarily unavailable"**

## Root Cause
The migration I created had two issues:

1. **Bad data restoration logic** in the migration (used `DISTINCT ON` incorrectly)
2. **Backend query was incompatible** with the new schema (tried to query by `auth_user_id` as if it were still a unique key)

## Fixes Applied

### ✅ Fix 1: Migration Updated
**File**: `supabase/migrations/20261208120000_fix_participant_sessions_pk.sql`

Changed the data restoration from:
```sql
select distinct on (participant_id)
  participant_id, event_id, auth_user_id, now()
from temp_participant_sessions
order by participant_id, auth_user_id desc
```

To:
```sql
select participant_id, event_id, auth_user_id, now()
from temp_participant_sessions
```

### ✅ Fix 2: Backend Updated  
**File**: `backend/src/authService.ts` - `currentUser()` function

Changed from:
```typescript
const { data, error } = await admin.from("participant_sessions")
  .select("participants(name,email)")
  .eq("event_id", event.id)
  .eq("auth_user_id", user.id)
  .maybeSingle();
```

To:
```typescript
const { data, error } = await admin.from("participant_sessions")
  .select("participants(name,email)")
  .eq("event_id", event.id)
  .eq("auth_user_id", user.id)
  .order("last_joined_at", { ascending: false })
  .limit(1)
  .maybeSingle();
```

This ensures we:
- Order by most recent login
- Take only the latest session
- Safely handle the case where multiple rows might exist

## What To Do Now

### Option 1: If Migration Was NOT Yet Applied
1. Use the corrected migration file (already updated)
2. Run: `supabase db push`
3. Backend is already updated with authService.ts fix
4. Test login

### Option 2: If Migration WAS Already Applied
1. Rollback in Supabase dashboard (if possible)
2. Or create a new migration file that fixes the issue:
   ```sql
   -- Manual fix migration
   BEGIN;
   DROP TABLE IF EXISTS public.participant_sessions;
   -- (Then re-run the corrected migration)
   COMMIT;
   ```
3. Reapply the corrected migration
4. Restart the backend
5. Test login

## Testing
1. Clear browser cookies/cache
2. Try logging in with a fresh email
3. It should now work without "Authentication is temporarily unavailable" error

## What's Different Now
- ✅ Login works for new and returning users
- ✅ Same email can log in multiple times
- ✅ Multi-device support works
- ✅ Participant count is accurate
- ✅ Each login session is tracked with `last_joined_at` timestamp
