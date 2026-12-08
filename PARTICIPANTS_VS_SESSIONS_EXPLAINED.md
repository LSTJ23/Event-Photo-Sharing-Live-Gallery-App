# Understanding: `participants` vs `participant_sessions`

## Quick Answer

The **duplicate name and email** you see is **NORMAL and EXPECTED** because:

- **`participants` table**: Stores event memberships (one per person per event)
- **`participant_sessions` table**: Stores login sessions (references participants)

Same person can appear in both tables multiple times across **different events**, but NOT duplicated within the same event.

---

## Table Purposes

### `participants` Table
**Purpose**: Track who is a member of which event

**Stores**: Event membership information
- `id`: Unique participant ID per event
- `event_id`: Which event they joined
- `email`: Their email address
- `name`: Their display name
- `auth_user_id`: (now nullable) Auth system reference
- `joined_at`: When they joined this event

**Constraints**:
- `UNIQUE (event_id, email)` ← **Key constraint**
- `UNIQUE (event_id, auth_user_id)`

**What this means**: One person per email per event (can't have same email twice in same event)

---

### `participant_sessions` Table  
**Purpose**: Track login sessions to the event

**Stores**: Login session information
- `participant_id`: Reference to which participant (FK to participants.id)
- `event_id`: Which event (FK to events.id)
- `auth_user_id`: Which auth session they used to log in
- `last_joined_at`: When they last logged in

**Constraints**:
- `UNIQUE (event_id, participant_id)` ← **Key constraint**
- FK to `participants(id, event_id)`

**What this means**: One session per participant per event (tracks which auth session is active)

---

## Real Example: Alice Joins Two Events

### Scenario:
Alice (alice@example.com) joins Event A, then later joins Event B

### In `participants` Table:
```
id   | event_id | email              | name  | joined_at
-----|----------|------------------- |-------|----------
001  | evt-A    | alice@example.com  | Alice | 2026-12-01
003  | evt-B    | alice@example.com  | Alice | 2026-12-02
```

✅ **TWO rows** (Alice in two different events)
✅ **NO duplicate** in the same event (event_id + email combo is unique)

### In `participant_sessions` Table:
```
participant_id | event_id | auth_user_id | last_joined_at
----------------|----------|------------|------------------
001             | evt-A    | aaa111     | 2026-12-08 10:30
003             | evt-B    | aaa111     | 2026-12-08 10:45
```

✅ **TWO rows** (Alice's sessions in two different events)
✅ **Same auth_user_id** (aaa111) because it's the same person
✅ **Different participant_id** because she's a different "participant" in each event

---

## Another Example: Alice Logs In Multiple Times to Same Event

### Scenario:
Alice joins Event A, logs out, then logs in again from a different browser

### First Login (Browser 1):
```
participants:
  id=001, event_id=evt-A, email=alice@example.com, name=Alice

participant_sessions:
  participant_id=001, event_id=evt-A, auth_user_id=aaa111, last_joined_at=10:30
```

### Second Login (Browser 2 - New auth_user_id = aaa222):
```
participants:
  id=001, event_id=evt-A, email=alice@example.com, name=Alice
  (SAME RECORD - reused)

participant_sessions (BEFORE FIX):
  ❌ FAILS: Tries to insert new row with aaa222
  But aaa222 is new PK, creates conflict with existing aaa111

participant_sessions (AFTER FIX):
  participant_id=001, event_id=evt-A, auth_user_id=aaa222, last_joined_at=10:45
  (UPDATED: same participant_id, auth_user_id changed, timestamp updated)
```

---

## Key Differences Summary

| Aspect | `participants` | `participant_sessions` |
|--------|---|---|
| **Purpose** | Event membership | Login sessions |
| **Primary Key** | `id` | `participant_id` (after fix) |
| **Data** | name, email, event_id | auth_user_id, last_joined_at |
| **Uniqueness** | One per (event_id, email) | One per (event_id, participant_id) |
| **Duplicates allowed across events?** | ✅ YES (same person, different events) | ✅ YES (same person, different events) |
| **Duplicates allowed within same event?** | ❌ NO | ❌ NO |

---

## Why Both Tables Exist?

### Why not just use `participants`?
- `participants` is focused on **WHO joined WHICH event**
- Stores static membership data (name, email, when joined)
- Doesn't track **HOW** they authenticated (which auth_user_id)

### Why have `participant_sessions`?
- Tracks **ACTIVE LOGIN SESSIONS**
- Records which auth system session is currently linked to a participant
- Tracks last login time
- Separates "membership" from "current session"
- Allows updating auth_user_id when same person logs in from different device

---

## The "Duplicates" Explained

You see names and emails repeated in `participant_sessions` because:

```
participants (all events):
  Alice → Event A, Event B, Event C (3 memberships)
  Bob   → Event A, Event D (2 memberships)

participant_sessions (all events):
  Alice → Event A session, Event B session, Event C session (3 sessions)
  Bob   → Event A session, Event D session (2 sessions)
```

**This is correct!** Not a bug. Same person in multiple events = multiple rows.

---

## Constraints Prevent Real Duplicates

What you **CAN'T have**:
```
participants:
❌ event_id=evt-A, email=alice@example.com (twice)
   ↑ UNIQUE constraint prevents this

participant_sessions:
❌ event_id=evt-A, participant_id=001 (twice)
   ↑ UNIQUE constraint prevents this
```

---

## Data Flow: One Login

```
User submits: email="alice@example.com", name="Alice", event_id="evt-A"
                              ↓
join_event_guest() function called
                              ↓
Step 1: INSERT into participants(event_id, email, name)
        ON CONFLICT (event_id, email) DO UPDATE
        → Returns participant_id = 001
                              ↓
Step 2: INSERT into participant_sessions(participant_id, event_id, auth_user_id, last_joined_at)
        ON CONFLICT (event_id, participant_id) DO UPDATE
        → Updates or creates session record
                              ↓
Result: 
  participants table: 1 record (Alice for evt-A)
  participant_sessions table: 1 record (Alice's session for evt-A)
```

---

## Why This Design is Good

✅ **Separation of Concerns**
- Participants = "Who is in this event?"
- Sessions = "Who is currently logged in?"

✅ **Accurate Attendance**
- Count participants by: `SELECT COUNT(*) FROM participants WHERE event_id = ?`
- One person = one count per event

✅ **Multi-Device Support**
- Same email, different device = updated session, not new participant

✅ **Audit Trail**
- last_joined_at tracks when they last accessed the event

✅ **Idempotent**
- Login multiple times = same participant, updated session

---

## Common Questions

**Q: Why is Alice in participants twice but with same email?**
A: Because she's in two **different events**. If she was in the same event twice, that would be a constraint violation.

**Q: Should participant_sessions show name and email?**
A: No, it's a session tracker. Get name/email by joining with participants table:
```sql
SELECT ps.*, p.name, p.email
FROM participant_sessions ps
JOIN participants p ON ps.participant_id = p.id
WHERE ps.event_id = ?
```

**Q: Why not combine both tables?**
A: Separation of concerns. Participants is about membership, sessions is about active logins.

**Q: Can one person have multiple sessions in same event?**
A: No, the UNIQUE constraint prevents it: one (event_id, participant_id) combo per session.

---

## Migration Impact

**Before the fix:**
- participant_sessions PK was `auth_user_id`
- Different device = different auth_user_id = insert fails
- Duplicates were prevented, but login failed

**After the fix:**
- participant_sessions PK is `participant_id`
- Different device = different auth_user_id = row updated
- Same behavior maintained, but now it works for multi-device login

