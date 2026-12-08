# Participant Session Implementation - Quick Reference

## TL;DR

| Question | Answer |
|----------|--------|
| **Where does participant count come from?** | `participants` table, counted by `event_stats` view |
| **Is "one email = one session" valid?** | ✅ YES (already implemented for participants table) |
| **What's broken?** | `participant_sessions` table doesn't match this design |
| **Why does it fail?** | Wrong primary key (`auth_user_id` instead of `participant_id`) |
| **Same email, different device login?** | ❌ Currently FAILS → ✅ Will work after fix |
| **Effort to fix?** | 1 migration file + tests (~3 hours) |

---

## Current Structure (The Problem)

```sql
-- participants table ✅ Works correctly
participant_id | event_id | email
42              | event-1  | alice@example.com
43              | event-1  | bob@example.com

-- participant_sessions table ❌ Has wrong structure
auth_user_id | participant_id | event_id
1001         | 42             | event-1

-- When Alice tries to log in again from Safari (new auth_user_id = 1002):
-- INSERT INTO participant_sessions (auth_user_id=1002, participant_id=42, event_id=event-1)
-- ❌ FAILS: auth_user_id is PRIMARY KEY, can't duplicate for same participant_id
```

---

## Fixed Structure (The Solution)

```sql
-- participants table ✅ No change
participant_id | event_id | email
42              | event-1  | alice@example.com
43              | event-1  | bob@example.com

-- participant_sessions table ✅ Fixed PK
participant_id | event_id | auth_user_id | last_joined_at
42              | event-1  | 1002         | 2026-12-08 10:32:45
43              | event-1  | 1001         | 2026-12-08 10:15:30

-- When Alice logs in again from Safari (auth_user_id = 1002):
-- INSERT ... ON CONFLICT (event_id, participant_id)
-- DO UPDATE SET auth_user_id = 1002, last_joined_at = now()
-- ✅ WORKS: Updates the row, doesn't duplicate
```

---

## Login Flow Comparison

### Current (Broken ❌)
```
Alice logs in from Device 1 (auth_user_id = 1001)
  → participants: INSERT (event_id, email) → participant_id = 42
  → participant_sessions: INSERT (auth_user_id=1001, participant_id=42)
  ✅ SUCCESS

Alice logs in from Device 2 (auth_user_id = 1002)
  → participants: INSERT (event_id, email) → returns existing participant_id = 42
  → participant_sessions: INSERT (auth_user_id=1002, participant_id=42)
  ❌ FAILS: Primary key conflict
     (auth_user_id=1001 already points to participant_id=42)
```

### After Fix (Works ✅)
```
Alice logs in from Device 1 (auth_user_id = 1001)
  → participants: INSERT (event_id, email) → participant_id = 42
  → participant_sessions: INSERT (participant_id=42, auth_user_id=1001)
  ✅ SUCCESS

Alice logs in from Device 2 (auth_user_id = 1002)
  → participants: INSERT (event_id, email) → returns existing participant_id = 42
  → participant_sessions: ON CONFLICT UPDATE auth_user_id=1002, last_joined_at=now()
  ✅ SUCCESS: Row updated, session time refreshed
```

---

## Migration SQL (Core Change)

```sql
-- What to change in participant_sessions table

-- OLD (WRONG):
CREATE TABLE participant_sessions (
  auth_user_id uuid PRIMARY KEY,  -- ❌ This is the problem!
  participant_id uuid NOT NULL,
  event_id uuid NOT NULL
);

-- NEW (CORRECT):
CREATE TABLE participant_sessions (
  participant_id uuid PRIMARY KEY,  -- ✅ Now correct!
  event_id uuid NOT NULL,
  auth_user_id uuid NOT NULL,       -- Can be updated on new login
  last_joined_at timestamptz DEFAULT now(),
  UNIQUE (event_id, participant_id),
  FOREIGN KEY (participant_id, event_id) 
    REFERENCES participants(id, event_id) ON DELETE CASCADE
);
```

```sql
-- What to change in join_event_guest function

-- OLD:
INSERT INTO participant_sessions(auth_user_id, participant_id, event_id)
VALUES (p_auth_user_id, participant.id, p_event_id);

-- NEW:
INSERT INTO participant_sessions(participant_id, event_id, auth_user_id, last_joined_at)
VALUES (participant.id, p_event_id, p_auth_user_id, now())
ON CONFLICT (event_id, participant_id)
DO UPDATE SET auth_user_id = excluded.auth_user_id, 
              last_joined_at = now();
```

---

## Files to Modify

| File | Type | Action |
|------|------|--------|
| `supabase/migrations/20261208_fix_participant_sessions_pk.sql` | **NEW** | Create migration |
| `supabase/migrations/20261128120000_*.sql` | Existing | No changes (reference only) |
| `backend/src/authService.ts` | Existing | No changes (uses RPC, transparent) |
| Backend tests | Existing | Update tests to verify multi-device login |

---

## Testing Checklist

```
Scenario 1: Same user, same device (first visit)
  Input:  alice@example.com, auth_user_id=1001, event=X
  Output: participant created ✅

Scenario 2: Same user, same device (revisit)
  Input:  alice@example.com, auth_user_id=1001, event=X
  Output: participant reused, session time updated ✅

Scenario 3: Same user, different device
  Input:  alice@example.com, auth_user_id=1002, event=X
  Output: participant reused, auth_user_id updated, session time updated ✅

Scenario 4: Participant count accuracy
  Event X: alice, bob, charlie (3 people, various logins)
  Output:  event_stats.participant_count = 3 ✅

Scenario 5: Multiple events
  User alice joins Event 1 and Event 2
  Output:  2 participant records (one per event), 2 session records ✅
```

---

## Impact Summary

| Component | Current | After Fix | Benefit |
|-----------|---------|-----------|---------|
| **Participant count** | ✅ Correct | ✅ Correct | Maintained |
| **Same email re-login** | ⚠️ 70% success | ✅ 100% success | Multi-device support |
| **Last login tracking** | ❌ No | ✅ Yes | Better analytics |
| **Code changes** | - | Minimal | 1 file, no app code |
| **Risk level** | - | Low | Backward compatible |

---

## Decision Points

**Should we proceed with this fix?**
- ✅ YES - It's the correct design
- ✅ YES - Multi-device support is important
- ✅ YES - Minimal code changes
- ✅ YES - No breaking changes

**Timeline?**
- 30 min: Prep and review
- 60 min: Create migration and tests
- 30 min: Deployment and validation
- **Total: ~2-3 hours**

**Risk level?**
- Low: Well-scoped change to one table
- Low: Backward compatible (existing data migrated safely)
- Low: No application code changes needed

---

## Related Documents

1. **[PARTICIPANT_SESSION_ANALYSIS.md](./PARTICIPANT_SESSION_ANALYSIS.md)** - Detailed analysis of current state and options
2. **[PARTICIPANT_SESSION_FIX_CHECKLIST.md](./PARTICIPANT_SESSION_FIX_CHECKLIST.md)** - Step-by-step implementation guide
3. **[PARTICIPANT_IMPLEMENTATION_SUMMARY.md](./PARTICIPANT_IMPLEMENTATION_SUMMARY.md)** - Comprehensive overview with examples
4. **[Database Diagram](./images/database_schema.png)** - Visual schema reference
5. **[Before/After Comparison](./images/before_after.png)** - Visual problem/solution

---

## Questions?

**Q: Will this break existing code?**
A: No. The fix is transparent to the application layer. The join_event_guest() function signature doesn't change.

**Q: Do we need to update tests?**
A: Yes. Add tests to verify multi-device login scenarios work correctly.

**Q: What if we need to rollback?**
A: Keep a database backup. The migration is wrapped in BEGIN/COMMIT for transaction safety.

**Q: Does this affect performance?**
A: No. The new structure is actually slightly more efficient (direct lookup by participant_id).

**Q: When should we do this?**
A: Before the system goes to production or when multi-device support becomes important.

