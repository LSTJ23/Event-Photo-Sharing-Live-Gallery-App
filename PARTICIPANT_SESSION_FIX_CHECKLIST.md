# Participant Session Implementation Fix - Complete Checklist

## Executive Summary

**Your implementation idea is valid and correct.**

✅ **Confirmed:**
- Participant count is based on the `participants` table (not `participant_sessions`)
- One email per event = one participant record is already implemented
- Your proposal to have one participant session per email per event is sound

⚠️ **Issue Found:**
- The `participant_sessions` table has the wrong primary key (`auth_user_id` instead of `participant_id`)
- This causes failures when the same email logs in with a different auth session

---

## Key Findings

### Where Participant Count Comes From
**Location**: `event_stats` view (line ~180 in `20261122150000_initial_schema.sql`)

```sql
CREATE VIEW public.event_stats AS
SELECT
  ...
  (SELECT COUNT(*) FROM public.participants p WHERE p.event_id = e.id) AS participant_count
  ...
```

**Result**: Counts distinct participants per event (one per email due to unique constraint)

### Current Design Issue

| Table | Current PK | Issue | Impact |
|-------|-----------|-------|--------|
| `participants` | `id` | ✅ Unique on `(event_id, email)` | ✅ Correctly enforces one per email per event |
| `participant_sessions` | `auth_user_id` | ❌ Not tied to email uniqueness | ❌ Same email, different device fails |

### Why It Fails
When user logs in a second time with the same email:
1. ✅ `participants` table: Finds existing record (upsert works)
2. ✅ `join_event_guest()`: Returns existing participant.id (501)
3. ❌ `participant_sessions`: Tries to insert with NEW auth_user_id (1002)
4. ❌ Foreign key constraint fails because `auth_user_id` PK can't have duplicate participant_id references

---

## Implementation Steps

### Step 1: Review Current Code
- [x] Schema location: `supabase/migrations/20261128120000_unverified_participant_attendance.sql`
- [x] Function: `join_event_guest()`
- [x] Auth service: `backend/src/authService.ts` → `joinEvent()`
- [x] Analytics: `backend/src/controllers/analyticsController.ts`

### Step 2: Create Migration File
Create: `supabase/migrations/20261208120000_fix_participant_sessions_pk.sql`

**Include:**
```sql
BEGIN;

-- Backup existing data
CREATE TEMP TABLE temp_sessions AS SELECT * FROM public.participant_sessions;

-- Drop old table
DROP TABLE public.participant_sessions;

-- Create new table with participant_id as PK
CREATE TABLE public.participant_sessions (
  participant_id uuid PRIMARY KEY REFERENCES public.participants(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  last_joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, participant_id),
  FOREIGN KEY (participant_id, event_id) 
    REFERENCES public.participants(id, event_id) ON DELETE CASCADE
);

-- Restore data with most recent auth_user_id
INSERT INTO public.participant_sessions (participant_id, event_id, auth_user_id, last_joined_at)
SELECT DISTINCT ON (participant_id)
  participant_id, event_id, auth_user_id, now()
FROM temp_sessions
ORDER BY participant_id, auth_user_id DESC;

-- Update function
CREATE OR REPLACE FUNCTION public.join_event_guest(...)
  ... ON CONFLICT (event_id, participant_id)
  DO UPDATE SET auth_user_id = excluded.auth_user_id, last_joined_at = now();

COMMIT;
```

### Step 3: Test Scenarios

**Test Case 1: Same email, same browser (first login)**
```
Input: email = "user@example.com", auth_user_id = 1001
Expected: Creates new participant and participant_sessions record ✅
```

**Test Case 2: Same email, different browser (second login)**
```
Input: email = "user@example.com", auth_user_id = 1002
Expected: Reuses participant record, updates participant_sessions ✅
Current: FAILS with FK constraint violation ❌
```

**Test Case 3: Participant count remains accurate**
```
Input: 5 unique emails join event X
Expected: participant_count = 5 ✅
After fix: participant_count = 5 ✅
```

---

## Validation Checklist

### Before Migration
- [ ] No existing participant_sessions records in production (or backup plan in place)
- [ ] No external systems querying participant_sessions directly
- [ ] No rate limiters or authentication checks using participant_sessions PK
- [ ] All auth flow tests pass locally

### After Migration
- [ ] `event_stats.participant_count` matches expected values
- [ ] Same email re-login works without errors
- [ ] `last_joined_at` is updated on subsequent logins
- [ ] No foreign key constraint violations in logs
- [ ] Analytics dashboard shows correct participant counts
- [ ] Photo uploads still linked to correct participant_id

### Performance Checks
- [ ] New index on `(event_id)` performs well
- [ ] Upsert query completes in <100ms
- [ ] No new query performance regressions

---

## Expected Behavior After Fix

### Login Flow
```
User enters: email = "alice@example.com", name = "Alice"
↓
join_event_guest() called with event_id, auth_user_id, email, name
↓
Step 1: Upsert into participants (event_id, email)
  → Returns participant_id = 42 (reused if exists)
↓
Step 2: Upsert into participant_sessions (participant_id, event_id)
  → Inserts new row OR updates auth_user_id + last_joined_at
↓
Result: Same participant record, session timestamp updated ✅
```

### Attendance Accuracy
```
Event X statistics:
- Unique emails joined: alice, bob, charlie (3 people)
- participant_count: 3 ✅
- Some logged in multiple times: alice (3x), bob (1x), charlie (2x)
- Still shows 3 participants (correct!)
```

---

## Files to Modify

1. **New Migration File**
   - Create: `supabase/migrations/20261208120000_fix_participant_sessions_pk.sql`
   - Contains: Schema changes, data migration, function update

2. **No code changes needed** (if migration handles function update)
   - Backend already calls `join_event_guest()` via RPC
   - New behavior is transparent to application code

3. **Optional: Documentation**
   - Update any internal docs about participant_sessions structure
   - Add note to README about schema change

---

## Rollback Plan

If migration fails:

```sql
-- Restore from temp table (if still in transaction)
DROP TABLE public.participant_sessions;
CREATE TABLE public.participant_sessions AS SELECT * FROM temp_sessions;

-- If committed and rolled back, restore from backup:
-- - Stop application
-- - Restore database from pre-migration backup
-- - Revert migration file from git
-- - Restart application
```

---

## Questions for Implementation

1. **Should we track who created the session?**
   - Current: No (might add `created_at` for created-time, separate from `last_joined_at`)
   - Recommendation: Keep simple for now

2. **Should session timeout be enforced?**
   - Current: No (session persists indefinitely)
   - Recommendation: Handled by auth layer, not needed here

3. **Should we audit auth_user_id changes?**
   - Current: No
   - Recommendation: Add to audit_logs if needed, but not required for this fix

---

## Success Criteria

- ✅ Same email can join event multiple times without errors
- ✅ Participant count matches distinct unique emails per event
- ✅ All existing tests pass
- ✅ New tests verify idempotent login behavior
- ✅ Database constraints enforce one participant per email per event
- ✅ Analytics dashboard shows accurate metrics

---

## Timeline

- **Phase 1 (Prep)**: Review code and create migration → 30 min
- **Phase 2 (Testing)**: Write and run tests locally → 1 hour
- **Phase 3 (Deployment)**: Run migration and validate → 30 min
- **Phase 4 (Verification)**: Monitor for issues → ongoing

**Total Estimated Time**: 2-3 hours

---

## Related Documentation

- [Schema Overview](./PARTICIPANT_SESSION_ANALYSIS.md)
- [Database Diagram](./images/database_schema_diagram.png)
- [Before/After Comparison](./images/before_after_comparison.png)
- [Implementation Summary](./implementation_summary.md)

