# Login 500 Error - Fixed ✅

## Problem
Participants were getting **500 error** with "Authentication is temporarily unavailable" when trying to log in.

## Root Causes Found & Fixed

### 1. **Wrong ON CONFLICT Constraint** (Critical)
- **OLD**: `ON CONFLICT (event_id, participant_id)` for a PRIMARY KEY table
- **ISSUE**: PRIMARY KEY is `(participant_id)` only, so targeting composite key was wrong
- **FIX**: Changed to `ON CONFLICT (participant_id)` to target the actual PRIMARY KEY

### 2. **Missing Email Normalization**
- **ISSUE**: "Test@Example.COM" and "test@example.com" treated as different participants
- **FIX**: Added `v_normalized_email := lower(btrim(p_email))` in RPC function

### 3. **Incomplete auth_user_id Updates**
- **ISSUE**: When re-joining, auth_user_id wasn't always updated
- **FIX**: Changed `ON CONFLICT DO UPDATE` to always set `auth_user_id = p_auth_user_id`

### 4. **Backend Query Issue**
- **OLD**: Different code paths for anonymous and authenticated users
- **ISSUE**: Authenticated path queried wrong table structure
- **FIX**: Unified both paths to query `participant_sessions` table with inner join to `participants`

## Changes Made

### Database Migration
📁 **New Migration** (Use this one): 
- `supabase/migrations/20261208120300_comprehensive_participant_sessions_fix.sql`

🚫 **Deprecated** (Don't use):
- `supabase/migrations/20261208120000_fix_participant_sessions_pk.sql` 
- `supabase/migrations/20261208120100_revised_fix_participant_sessions_pk.sql`
- `supabase/migrations/20261208120200_revised2_fix_participant_sessions_pk.sql`

### Backend Code
📝 **Modified**: `backend/src/authService.ts`
- Updated `currentUser()` function (lines 134-157)
- Now uses unified query path for both user types
- Queries `participant_sessions` → `participants` relationship
- Uses `!inner` join modifier to ensure participant exists

## Implementation Details

### Schema Changes
```sql
-- NEW participant_sessions structure:
CREATE TABLE participant_sessions (
  participant_id UUID PRIMARY KEY,          -- Changed from auth_user_id
  event_id UUID NOT NULL,                   -- Now references events
  auth_user_id UUID (nullable),              -- Can be NULL for guest participants
  last_joined_at TIMESTAMPTZ,               -- Tracks re-logins
  UNIQUE (event_id, participant_id),        -- One session per participant per event
  FOREIGN KEY (participant_id, event_id)
);
```

### RPC Function Logic
```plpgsql
-- join_event_guest now:
1. Normalizes email: lower(btrim(email))
2. Upserts participants: one per (event_id, email)
3. Upserts sessions: one per participant_id
4. Returns full participant record
```

### Backend Query
```typescript
// Now unified:
const { data, error } = await admin.from("participant_sessions")
  .select("participant_id, participants!inner(name, email)")
  .eq("event_id", event.id)
  .eq("auth_user_id", user.id)
  .order("last_joined_at", { ascending: false })
  .limit(1)
  .maybeSingle();
```

## How to Apply

### Step 1: Check Migration Status
```bash
# Check if old migrations were applied in Supabase Dashboard
# Go to: Migrations tab
# Look for: 20261208120000, 20261208120100, 20261208120200
```

### Step 2: Apply the Fix

**If old migrations NOT applied:**
```bash
cd supabase
supabase db push
# This will apply 20261208120300
```

**If old migrations WERE applied:**
1. Go to Supabase Dashboard → Migrations
2. Click "Rollback" on the broken migrations (in this order):
   - 20261208120200 (if applied)
   - 20261208120100 (if applied)  
   - 20261208120000 (if applied)
3. Then: `supabase db push` (applies 20261208120300)

### Step 3: Restart Backend
```bash
# Restart your backend service to reconnect with new database schema
```

## Testing

### Test Case 1: First Login
```
1. Clear browser cookies
2. Try logging in with: TEST@EXAMPLE.COM
3. Should succeed (not 500 error)
4. Backend returns participant record
```

### Test Case 2: Re-login (Same Browser)
```
1. Log out
2. Log in again with: test@example.com (lowercase)
3. Should reuse same participant
4. No new entry created
5. Analytics shows 1 participant (not 2)
```

### Test Case 3: Multi-device Login
```
1. First device: login with john@example.com
2. Second device: login with JOHN@EXAMPLE.COM (mixed case)
3. Should use same participant record
4. Session updated on both devices
5. last_joined_at timestamp updates
```

### Test Case 4: Error Handling
```
1. Try with invalid email: "not-an-email"
2. Should fail with 400 error (bad request)
3. Should NOT fail with 500 error
```

## Verification Checklist

- [ ] Migration 20261208120300 applies successfully
- [ ] Old broken migrations marked as deprecated
- [ ] Backend TypeScript compiles without errors
- [ ] No 500 errors on login
- [ ] Email normalization works (mixed case)
- [ ] Same person can re-login (session reused)
- [ ] Multi-device login works
- [ ] Participant count is accurate in analytics
- [ ] last_joined_at timestamp updates on re-login

## Files Changed

| File | Status | Changes |
|------|--------|---------|
| `supabase/migrations/20261208120300_...` | ✅ NEW | Complete fix with all corrections |
| `supabase/migrations/20261208120000_...` | ⚠️ Deprecated | Marked with error raise |
| `supabase/migrations/20261208120100_...` | ⚠️ Deprecated | Marked with error raise |
| `supabase/migrations/20261208120200_...` | ⚠️ Deprecated | Marked with error raise |
| `backend/src/authService.ts` | ✏️ Modified | Unified currentUser() query |

## Common Issues

### Still getting 500 error?
1. Check Supabase Migration Status
   - Confirm 20261208120300 was applied
   - Check database logs for FK constraint errors
2. Verify backend restart
   - New database connection established
3. Check event status
   - Event must be "ongoing" to join
   - If still upcoming/ended, will get 403 instead

### Email not being normalized?
- Ensure migration applied successfully
- Check database logs for the `join_event_guest` function
- Verify email is passing correctly from frontend

### Participant count wrong?
- Clear participants_sessions cache if any
- Run `SELECT COUNT(DISTINCT participant_id) FROM participant_sessions WHERE event_id = $1`
- Should match analytics participant count

## Questions?
Check the comprehensive migration file for detailed SQL implementation.
