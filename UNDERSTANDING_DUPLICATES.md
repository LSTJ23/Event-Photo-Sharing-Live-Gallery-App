# Understanding "Duplicates" in `participant_sessions`

## The Short Answer

**The "duplicates" you see are NOT duplicates - they're EXPECTED.**

Same person (same email/name) appearing multiple times in both tables is **normal, correct, and by design**.

---

## Key Principle

```
participants table:
├── Stores: "Who is a member of which event?"
└── One row per person per event

participant_sessions table:
├── Stores: "Who is logged in to which event?"
└── One row per person per event (but tracks auth sessions)

Same person → Multiple events → Multiple rows in both tables
```

---

## Concrete Example

### Your Database Has:
- Event A: Alice and Bob
- Event B: Alice and Charlie
- Event C: Bob

### In `participants` table - You See Alice 2 Times:
```
✅ CORRECT - this is expected

| id  | event_id | email              | name  |
|-----|----------|------------------- |-------|
| 001 | event-A  | alice@example.com  | Alice |
| 003 | event-B  | alice@example.com  | Alice |
| 002 | event-A  | bob@example.com    | Bob   |
| 004 | event-C  | bob@example.com    | Bob   |
| 005 | event-B  | charlie@example.com| Charlie|

Participant count per event:
- Event A: 2 people (Alice, Bob)
- Event B: 2 people (Alice, Charlie)
- Event C: 1 person (Bob)
```

### In `participant_sessions` table - You See Alice 2 Times:
```
✅ CORRECT - this is expected

| participant_id | event_id | auth_user_id | last_joined_at      |
|----------------|----------|------------|---------------------|
| 001            | event-A  | auth-aaa   | 2026-12-08 10:30:00 |
| 003            | event-B  | auth-aaa   | 2026-12-08 10:45:00 |
| 002            | event-A  | auth-bbb   | 2026-12-08 10:15:00 |
| 004            | event-C  | auth-bbb   | 2026-12-08 11:00:00 |
| 005            | event-B  | auth-ccc   | 2026-12-08 11:30:00 |

Same auth_user_id (auth-aaa) in multiple rows is NORMAL
(Same person in different events)
```

---

## Why This Design is Correct

| Aspect | Explanation |
|--------|------------|
| **Same email multiple times** | Different rows for different events - correct! |
| **Same auth_user_id multiple times** | Same person in multiple events - correct! |
| **Different participant_id per event** | Each event has own participant record - correct! |
| **One row per person per event** | Enforced by UNIQUE constraints - correct! |

---

## What WOULD Be a Problem

### ❌ True Duplicate (PREVENTED by constraint):
```
participants table:
| id  | event_id | email             | name  |
|-----|----------|------------------ |-------|
| 001 | event-A  | alice@example.com | Alice |
| 002 | event-A  | alice@example.com | Alice |
        └─ SAME EVENT, SAME EMAIL - THIS VIOLATES UNIQUE CONSTRAINT ❌
           Database prevents this automatically
```

### ❌ True Duplicate (PREVENTED by constraint):
```
participant_sessions table (before fix):
| auth_user_id | participant_id | event_id |
|--------------|----------------|----------|
| auth-aaa     | 001            | event-A  |
| auth-aaa     | 001            | event-A  |
  └─ SAME PRIMARY KEY - THIS VIOLATES PRIMARY KEY CONSTRAINT ❌
     Database prevents this automatically

(This was the problem the migration fixes)
```

---

## The Migration Fixes This

### BEFORE (Wrong):
```
participant_sessions PK: auth_user_id

Problem: One auth_user_id can't link to multiple events
Result: Same person, different device → FAILS ❌

Scenario: Alice logs in from iPhone, then iPad
├─ iPhone (auth_user_id=aaa111) → participant_id=001, event-A ✓
└─ iPad (auth_user_id=aaa222) → participant_id=001, event-A ✗ FAILS
   (aaa111 already links to participant_id=001, can't repeat)
```

### AFTER (Correct):
```
participant_sessions PK: participant_id

Benefit: One participant_id can have different auth_user_id per login
Result: Same person, different device → WORKS ✓

Scenario: Alice logs in from iPhone, then iPad
├─ iPhone (auth_user_id=aaa111) → participant_id=001, event-A ✓
└─ iPad (auth_user_id=aaa222) → participant_id=001, event-A ✓ WORKS
   (participant_id=001 is reused, auth_user_id updated)
```

---

## Verifying It's Not a Real Problem

### Query to Check for Real Duplicates:
```sql
-- Should return 0 rows (no real duplicates)
SELECT event_id, email, COUNT(*) as count
FROM participants
GROUP BY event_id, email
HAVING COUNT(*) > 1;

-- Should return 0 rows (no real duplicates)
SELECT event_id, participant_id, COUNT(*) as count
FROM participant_sessions
GROUP BY event_id, participant_id
HAVING COUNT(*) > 1;
```

### Query to Show Same Person in Multiple Events:
```sql
-- Should return expected results
SELECT email, COUNT(DISTINCT event_id) as events_joined
FROM participants
GROUP BY email
ORDER BY events_joined DESC;

-- Alice appears in 3 events = 3 rows in participants = ✓ CORRECT
```

---

## Why Both Tables?

| Need | Table | Query |
|------|-------|-------|
| "How many unique people joined Event A?" | participants | `SELECT COUNT(*) FROM participants WHERE event_id='A'` |
| "Which events did Alice join?" | participants | `SELECT event_id FROM participants WHERE email='alice@example.com'` |
| "Who is currently logged into Event A?" | participant_sessions | `SELECT * FROM participant_sessions WHERE event_id='A'` |
| "When did Alice last log into Event B?" | participant_sessions | `SELECT last_joined_at FROM participant_sessions WHERE participant_id=X` |

---

## Summary

| Scenario | Is it OK? | Why? |
|----------|----------|------|
| Same email in participants, different events | ✅ YES | Each event needs its own record |
| Same email in participants, same event | ❌ NO | UNIQUE constraint prevents this |
| Same participant_id in participant_sessions, different events | ✅ YES | Each event session is tracked separately |
| Same participant_id in participant_sessions, same event | ❌ NO | UNIQUE constraint prevents this |
| Same person with different auth_user_id in participant_sessions | ✅ YES (after fix) | Different login device = different auth_user_id |

---

## Migration Summary

The fix changes `participant_sessions` PK but doesn't change this:
- Same person still appears in multiple rows (across different events) ✓
- Same person still appears only once per event (within that event) ✓
- Multi-device login now works correctly ✓
- No data duplication issues ✓

