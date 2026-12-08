# Quick Fix Reference - Login Error

## The Problem
500 error: "Authentication is temporarily unavailable"

## The Root Cause
1. ON CONFLICT clause targeted wrong constraint in join_event_guest()
2. Missing email normalization
3. Data restoration had NULL value issues

## The Solution

### In Migration: `20261208120100_revised_fix_participant_sessions_pk.sql`

**Key Change in join_event_guest() function:**

```sql
-- BEFORE (broken):
insert into public.participant_sessions(participant_id, event_id, auth_user_id, last_joined_at)
values (participant.id, p_event_id, p_auth_user_id, now())
on conflict (event_id, participant_id)  -- ❌ WRONG
do update set auth_user_id = excluded.auth_user_id, ...

-- AFTER (fixed):
insert into public.participant_sessions(participant_id, event_id, auth_user_id, last_joined_at)
values (participant.id, p_event_id, p_auth_user_id, now())
on conflict (participant_id)  -- ✅ CORRECT (use PRIMARY KEY)
do update set auth_user_id = excluded.auth_user_id, ...
```

**Additional Fix - Email Normalization:**

```sql
-- BEFORE:
insert into public.participants(event_id, email, name)
values (p_event_id, p_email, p_name)  -- ❌ No normalization

-- AFTER:
v_normalized_email := lower(btrim(p_email));
insert into public.participants(event_id, email, name)
values (p_event_id, v_normalized_email, p_name)  -- ✅ Normalized
```

**Additional Fix - Null Filtering in Data Restoration:**

```sql
-- BEFORE:
create temp table temp_participant_sessions as
select * from public.participant_sessions;  -- ❌ Might have nulls

-- AFTER:
create temp table temp_participant_sessions as
select * from public.participant_sessions
where participant_id is not null 
  and event_id is not null 
  and auth_user_id is not null;  -- ✅ Filtered for non-nulls
```

## Why This Works

| Issue | Fix | Result |
|-------|-----|--------|
| ON CONFLICT targeting composite key | Use PRIMARY KEY instead | Conflicts resolve correctly |
| Case-sensitive email matching | Add normalization | "Test@example.com" matches "test@example.com" |
| NULL values in temp table | Filter with WHERE clause | No foreign key violations |

## To Apply

1. **If using the revised migration** (20261208120100):
   ```bash
   supabase db push
   ```

2. **If old migration was applied, need to rollback**:
   - Use Supabase dashboard to rollback
   - Then run revised migration

3. **Backend is already fixed** (authService.ts)

## Test

```
1. Clear cookies
2. Login with any email
3. Should succeed
4. Login again with same email
5. Should work without error
```

## Status

✅ All fixes are in place
✅ Ready to apply revised migration
✅ Backend code is updated
