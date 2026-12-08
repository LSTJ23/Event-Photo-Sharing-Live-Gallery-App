# Participant Counting & Sessions - Implementation Summary

## Your Questions ✅ Answered

### Question 1: "Where does the number of participants come from?"
**Answer:** The `participants` table, specifically this database view:

```sql
-- From: supabase/migrations/20261122150000_initial_schema.sql
CREATE VIEW public.event_stats AS
SELECT
  ...
  (SELECT COUNT(*) FROM public.participants p WHERE p.event_id = e.id) AS participant_count
  ...
```

**NOT** from `participant_sessions` table. The `participant_sessions` table is just a session tracking table.

---

### Question 2: "Is it valid to have one participant session per email?"
**Answer:** ✅ **YES, absolutely valid.** In fact, it's already partially implemented this way.

#### Current Design (Already Working):
- ✅ `participants` table has: `UNIQUE (event_id, email)`
- ✅ One email per event = one participant record
- ✅ `join_event_guest()` function uses upsert to reuse participant record
- ✅ Participant count is accurate

#### What Needs Fixing:
- ❌ `participant_sessions` table structure doesn't match this design
- ❌ Current PK: `auth_user_id` (should be `participant_id`)
- ❌ Same email → different device → **FAILS** to log in again

---

## The Core Issue

### Problem Scenario:

```
Scenario: Same person (same email) logs in with different devices

User: alice@example.com
Device 1 (Chrome, auth_user_id = 1001):
  ✅ Joins event successfully
  ✅ Record created in participants (participant_id = 42)
  ✅ Record created in participant_sessions (auth_user_id = 1001)

Device 2 (Safari, auth_user_id = 1002):
  ✅ Joins event (finds existing participant_id = 42)
  ❌ Tries to create participant_sessions with auth_user_id = 1002
  ❌ FAILS: auth_user_id is PRIMARY KEY, can't have foreign key to same participant_id
  ❌ Error: "Foreign key constraint violated"

Result: User CANNOT join from second device ❌
```

### Why This Happens:

**Current participant_sessions structure:**
```sql
CREATE TABLE participant_sessions (
  auth_user_id uuid PRIMARY KEY,  -- ← Only ONE auth_user_id allowed globally
  participant_id uuid NOT NULL,   -- ← Can point to same participant from different auth_user_id
  event_id uuid NOT NULL
);

-- Foreign key allows:
FOREIGN KEY (participant_id, event_id) REFERENCES participants(id, event_id)

-- But PRIMARY KEY on auth_user_id creates conflict:
-- auth_user_id = 1001 → participant_id = 42 ✅
-- auth_user_id = 1002 → participant_id = 42 ❌ (same participant_id from different auth_user_id)
```

---

## The Solution

### Change the Primary Key:

**FROM:**
```sql
CREATE TABLE participant_sessions (
  auth_user_id uuid PRIMARY KEY,  -- ❌ Wrong! Limits to one auth session
  participant_id uuid NOT NULL,
  event_id uuid NOT NULL
);
```

**TO:**
```sql
CREATE TABLE participant_sessions (
  participant_id uuid PRIMARY KEY,  -- ✅ Correct! One per participant
  event_id uuid NOT NULL,
  auth_user_id uuid NOT NULL,       -- Can change on new login
  last_joined_at timestamptz DEFAULT now(),  -- Track login time
  
  UNIQUE (event_id, participant_id),
  FOREIGN KEY (participant_id, event_id) 
    REFERENCES participants(id, event_id) ON DELETE CASCADE
);
```

### Update the Join Function:

**FROM:**
```plpgsql
INSERT INTO participant_sessions(auth_user_id, participant_id, event_id)
VALUES (p_auth_user_id, participant.id, p_event_id);
```

**TO:**
```plpgsql
INSERT INTO participant_sessions(participant_id, event_id, auth_user_id, last_joined_at)
VALUES (participant.id, p_event_id, p_auth_user_id, now())
ON CONFLICT (event_id, participant_id)
DO UPDATE SET auth_user_id = excluded.auth_user_id, 
              last_joined_at = now();
```

---

## Why This Fix Works

### Same Device (First Login):
```
User alice@example.com logs in
↓
Step 1: INSERT into participants (event_id, email) → returns participant_id = 42
Step 2: INSERT into participant_sessions (participant_id = 42, auth_user_id = 1001)
Result: ✅ Record created
```

### Same Device (Second Login):
```
User alice@example.com logs in again (same browser)
↓
Step 1: INSERT into participants (event_id, email) → returns participant_id = 42 (reused!)
Step 2: INSERT into participant_sessions (participant_id = 42, auth_user_id = 1001)
        ON CONFLICT: auth_user_id stays 1001, last_joined_at updated
Result: ✅ Record updated (not duplicated)
```

### Different Device (Second Login):
```
User alice@example.com logs in with different browser
↓
Step 1: INSERT into participants (event_id, email) → returns participant_id = 42 (reused!)
Step 2: INSERT into participant_sessions (participant_id = 42, auth_user_id = 1002)
        ON CONFLICT: auth_user_id = 1001 → updated to 1002, last_joined_at updated
Result: ✅ Record updated (now tracks new auth session) ✅
```

### Multiple Different People:
```
Event has 3 people: alice, bob, charlie
Each logs in multiple times from different devices

participants table: 3 records (alice_id=42, bob_id=43, charlie_id=44)
participant_sessions: 3 records (one per participant_id)
  - participant_id=42: auth_user_id = latest_alice_device
  - participant_id=43: auth_user_id = latest_bob_device
  - participant_id=44: auth_user_id = latest_charlie_device

event_stats.participant_count = 3 ✅ (accurate!)
```

---

## Implementation Checklist

### Before Starting:
- [ ] Review `supabase/migrations/20261128120000_unverified_participant_attendance.sql`
- [ ] Check if any existing participant_sessions records in production
- [ ] Search codebase for any direct queries to participant_sessions table
- [ ] Identify all test files that touch authentication flow

### Migration File (`20261208_fix_participant_sessions_pk.sql`):
- [ ] Back up existing participant_sessions data
- [ ] Drop old table with constraints
- [ ] Create new table with participant_id PK
- [ ] Restore data (map to most recent auth_user_id per participant)
- [ ] Update join_event_guest() function with upsert logic
- [ ] Add indexes for performance
- [ ] Grant appropriate permissions

### Testing:
- [ ] Same email, first login → creates records ✅
- [ ] Same email, different browser → updates records ✅
- [ ] Multiple users → participant_count accurate ✅
- [ ] No foreign key constraint violations ✅
- [ ] Analytics dashboard still works ✅

### Validation:
- [ ] Run in test environment first
- [ ] Check event_stats view returns correct counts
- [ ] Verify last_joined_at timestamp updates
- [ ] Deploy to production
- [ ] Monitor for errors (20 min observation period)

---

## Impact Analysis

### What Changes:
- ✅ participant_sessions structure (new primary key)
- ✅ join_event_guest() function (adds upsert logic)
- ✅ Behavior: Same email can log in multiple times from multiple devices

### What Stays the Same:
- ✅ Participant count calculation (still based on participants table)
- ✅ Attendance tracking (still accurate)
- ✅ Photo uploads (still linked to participant_id)
- ✅ All other APIs and controllers (no code changes needed)

### Performance:
- ✅ Faster upserts (fewer constraint checks)
- ✅ Cleaner queries (direct participant_id lookup)
- ✅ No negative impact

---

## Comparison: Before vs After

| Scenario | Before | After |
|----------|--------|-------|
| **Same email, same device, login 2nd time** | ✅ Works | ✅ Works |
| **Same email, different device** | ❌ FAILS | ✅ Works |
| **Participant count accuracy** | ✅ Correct | ✅ Correct |
| **Track last login time** | ❌ No | ✅ Yes |
| **Idempotent login** | ⚠️ Partial | ✅ Full |
| **Data consistency** | ⚠️ Medium | ✅ High |

---

## Code Locations

| File | Purpose | Line | Action |
|------|---------|------|--------|
| `supabase/migrations/20261128120000_*.sql` | Current schema | ~26 | Review |
| `supabase/migrations/20261208_fix_*.sql` | **NEW** | - | Create migration |
| `backend/src/authService.ts` | Login logic | ~92 | Review (no changes needed) |
| `backend/src/controllers/analyticsController.ts` | Counting | ~24 | Review (no changes needed) |

---

## Success Metrics

After implementation:
1. ✅ 100% success rate on same-email re-login
2. ✅ Accurate participant counts in analytics
3. ✅ No foreign key constraint errors in logs
4. ✅ All tests passing
5. ✅ event_stats view returns correct values

---

## Summary

**Your implementation idea is correct:**
- ✅ One email per event should = one participant record ← Already correct
- ✅ One participant session per email per event ← Good idea, needs fix
- ✅ Accurate attendance tracking ← Will be maintained

**The fix is straightforward:**
- Change `participant_sessions` PK from `auth_user_id` to `participant_id`
- Update the join function to use upsert
- One migration file, no application code changes

**Timeline:** 2-3 hours total (prep, testing, deployment, validation)

**Risk Level:** Low (backward compatible, well-scoped change)

**Benefit:** Full support for multi-device logins with accurate attendance tracking

