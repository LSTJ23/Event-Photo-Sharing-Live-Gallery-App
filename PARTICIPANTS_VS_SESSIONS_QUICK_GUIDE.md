# Quick Comparison: `participants` vs `participant_sessions`

## Side-by-Side Comparison

```
PARTICIPANTS TABLE                  PARTICIPANT_SESSIONS TABLE
════════════════════════════════════════════════════════════════════════════════

Purpose: Event Memberships          Purpose: Login Sessions
─────────────────────────────────────────────────────────────────────────────

What it stores:
  • WHO joined WHICH event          • WHICH auth session is linked
  • Static membership info          • Session tracking & login time
  • name, email, event_id           • auth_user_id, last_joined_at

Primary Key:
  id (uuid)                         participant_id (uuid, after fix)

Foreign Keys:
  auth_user_id (now optional)       participant_id → participants.id
  event_id → events.id              event_id → events.id

Uniqueness Constraint:
  UNIQUE (event_id, email)          UNIQUE (event_id, participant_id)
  UNIQUE (event_id, auth_user_id)

Rows per person per event:
  ✅ Exactly 1                       ✅ Exactly 1

Rows per person across all events:
  ✅ N rows (one per event)         ✅ N rows (one per event)
```

---

## Example: Why There Are "Duplicates"

### Alice's Data in `participants` Table:
```
participant_id | event_id | email              | name
───────────────┼──────────┼────────────────────┼──────
     001       | evt-A    | alice@example.com  | Alice
     003       | evt-B    | alice@example.com  | Alice
     005       | evt-C    | alice@example.com  | Alice
```

**Q: Why does "alice@example.com" appear 3 times?**
A: Because Alice joined **3 different events**. Each event has its own participant record.

### Alice's Data in `participant_sessions` Table:
```
participant_id | event_id | auth_user_id | last_joined_at
───────────────┼──────────┼──────────────┼─────────────────────
     001       | evt-A    | aaa111       | 2026-12-08 10:30:00
     003       | evt-B    | aaa111       | 2026-12-08 10:45:00
     005       | evt-C    | aaa111       | 2026-12-08 11:00:00
```

**Q: Why are there multiple "participant_id" values for Alice?**
A: Because they point to different events. Each row is a separate event membership.

**NOT a duplicate.** These are intentional separate records.

---

## When Duplicates ARE Prevented

### In `participants` table - Within Same Event:
```
❌ CANNOT have:
participant_id | event_id | email
     001       | evt-A    | alice@example.com
     002       | evt-A    | alice@example.com    ← UNIQUE constraint prevents!

✅ ALLOWED:
participant_id | event_id | email
     001       | evt-A    | alice@example.com
     003       | evt-B    | alice@example.com    ← Different event OK
```

### In `participant_sessions` table - Within Same Event:
```
❌ CANNOT have:
participant_id | event_id | auth_user_id
     001       | evt-A    | aaa111
     001       | evt-A    | aaa222             ← UNIQUE constraint prevents!

✅ ALLOWED:
participant_id | event_id | auth_user_id
     001       | evt-A    | aaa111
     003       | evt-B    | aaa111             ← Different event OK
```

---

## Real-World Scenario

### Situation: 
- Event A has: Alice, Bob, Charlie (3 people)
- Event B has: Alice, Bob, Diana (3 people)
- Total unique people: 4 (Alice, Bob, Charlie, Diana)

### In `participants` table:
```
participant_id | event_id | email
───────────────┼──────────┼──────────────────
     1         | evt-A    | alice@example.com
     2         | evt-A    | bob@example.com
     3         | evt-A    | charlie@example.com
     4         | evt-B    | alice@example.com
     5         | evt-B    | bob@example.com
     6         | evt-B    | diana@example.com

Total rows: 6
Alice appears: 2 times (once per event)
Bob appears: 2 times (once per event)
```

### In `participant_sessions` table (after fix):
```
participant_id | event_id | auth_user_id
───────────────┼──────────┼──────────────
     1         | evt-A    | auth-aaa
     2         | evt-A    | auth-bbb
     3         | evt-A    | auth-ccc
     4         | evt-B    | auth-aaa
     5         | evt-B    | auth-bbb
     6         | evt-B    | auth-ddd

Total rows: 6
Alice appears: 2 times (once per event)
Bob appears: 2 times (once per event)
```

### Participant Count per Event:
```
Event A: 3 participants (Alice, Bob, Charlie)
Event B: 3 participants (Alice, Bob, Diana)

Calculation: SELECT COUNT(DISTINCT email) FROM participants WHERE event_id = 'evt-A'
Result: 3 ✓
```

---

## Table Relationships

```
1 Event → Many Participants
   ↓
   └── participants(event_id) = events(id)

1 Participant → 1 Session (after fix)
   ↓
   └── participant_sessions(participant_id) = participants(id)

Chaining:
Event → Participants → Participant_Sessions
(1)   →   (N)      →        (N, but 1 per participant per event)
```

---

## Why This Design?

### ✅ Separation of Concerns
- **participants**: "Who is a member of which event?"
- **participant_sessions**: "Who is currently logged in?"

### ✅ Scalability
- One person can join multiple events independently
- Each membership is tracked separately
- Each session is tracked independently

### ✅ Accuracy
- Participant count = `COUNT(*) FROM participants WHERE event_id = ?`
- Counts each event membership exactly once
- Same person in 2 events = counts as 2 participants (correct!)

### ✅ Flexibility
- Track last login time per session
- Support multi-device login (same person, different auth sessions)
- Audit who was present at which events

---

## Common Misconceptions

| Misconception | Reality |
|---------------|---------|
| "Same email twice = duplicate/error" | ✓ Normal! Just different events. No constraint violation. |
| "participant_sessions should have name/email" | ✓ No! That's participants table's job. Keep session table focused. |
| "One person can't be in multiple events" | ✓ They can! Separate row for each event. |
| "One person can't have multiple sessions" | ✓ Correct. One session per event (after fix). |
| "Duplicates are a data quality issue" | ✓ No! They're intentional for multi-event support. |

---

## Migration Impact

The fix changes `participant_sessions` PK but doesn't change this behavior:
- Same person still appears in multiple rows (across different events)
- Same person still appears only once per event (within that event)
- No data duplication or quality issues
- Multi-device support now works correctly

