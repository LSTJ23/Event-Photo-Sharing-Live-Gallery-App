# Migration Issue & Fixes Applied

## Problem Identified
The error "Authentication is temporarily unavailable" when logging in is caused by:

1. **Migration Issue**: The original migration had a problematic data restoration query using `DISTINCT ON` which could cause data inconsistency
2. **Backend Query Issue**: The `currentUser()` function in authService.ts was querying `participant_sessions` by `auth_user_id` as if it were a unique key, but it's no longer the primary key after the migration

## Fixes Applied

### Fix 1: Updated Migration (`20261208120000_fix_participant_sessions_pk.sql`)
**Problem**: Data restoration used `DISTINCT ON` which doesn't guarantee correct ordering
```sql
-- OLD (problematic):
select distinct on (participant_id)
  participant_id, event_id, auth_user_id, now()
from temp_participant_sessions
order by participant_id, auth_user_id desc
```

**Solution**: Simplified to just restore all data as-is (since there shouldn't be duplicates by design)
```sql
-- NEW (correct):
insert into public.participant_sessions (participant_id, event_id, auth_user_id, last_joined_at)
select participant_id, event_id, auth_user_id, now()
from temp_participant_sessions
on conflict do nothing;
```

### Fix 2: Updated `authService.ts` - `currentUser()` function
**Problem**: Querying by `auth_user_id` without ordering or limiting could return multiple rows or fail
```typescript
// OLD (broken):
const { data, error } = await admin.from("participant_sessions")
  .select("participants(name,email)")
  .eq("event_id", event.id)
  .eq("auth_user_id", user.id)
  .maybeSingle();  // ← Could fail if multiple rows exist
```

**Solution**: Added `.order().limit(1)` to handle the case where multiple rows exist (take most recent)
```typescript
// NEW (fixed):
const { data, error } = await admin.from("participant_sessions")
  .select("participants(name,email)")
  .eq("event_id", event.id)
  .eq("auth_user_id", user.id)
  .order("last_joined_at", { ascending: false })
  .limit(1)
  .maybeSingle();  // ← Now safely returns most recent session
```

## What Changed

| Component | Before | After | Why |
|-----------|--------|-------|-----|
| `participant_sessions` PK | `auth_user_id` | `participant_id` | Enable multi-device login |
| Data restoration in migration | `DISTINCT ON` with order | Simple INSERT from temp | Avoid data corruption |
| `currentUser()` query | Filter by `auth_user_id` only | Filter + order + limit | Handle multiple rows safely |

## Steps to Apply Fixes

1. **If the migration hasn't been applied yet**:
   - Delete the malformed migration file from Supabase
   - Use the updated migration file: `20261208120000_fix_participant_sessions_pk.sql`
   - Run: `supabase db push`

2. **If the migration was already applied**:
   - Rollback the migration
   - Reapply with the fixed version
   - Restart the backend

3. **Backend is already updated** with the authService.ts fix

## Testing After Fix

```bash
# 1. Clear browser cache/cookies
# 2. Try logging in with a fresh email
# 3. Try logging in again with the same email (should work now)
# 4. Try logging in from different browser/device
```

## Expected Result
- ✅ Login no longer throws "Authentication is temporarily unavailable"
- ✅ Same email can join same event multiple times
- ✅ Multi-device support works
- ✅ Participant count remains accurate

## Files Modified
1. `supabase/migrations/20261208120000_fix_participant_sessions_pk.sql` - Fixed data restoration
2. `backend/src/authService.ts` - Fixed currentUser() query to handle multiple sessions safely
