# Live Gallery Display Sync - Testing Guide

## Prerequisites

1. Backend and frontend should be running
2. Supabase migration applied: `20261209012800_display_state_sync.sql`
3. At least one event with photos created
4. Admin/organizer and participant accounts created

## Setup Steps

### 1. Apply the Database Migration

```bash
# Navigate to Supabase folder
cd supabase

# Apply the migration
supabase migration up
```

This creates the `display_state` table with Realtime support.

### 2. Verify Environment Variables

Frontend needs:
```
NEXT_PUBLIC_SUPABASE_URL=<your-supabase-url>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-supabase-anon-key>
```

### 3. Start Services

```bash
# Terminal 1: Backend
cd backend
npm run dev

# Terminal 2: Frontend
cd frontend
npm run dev
```

## Testing Scenarios

### Scenario 1: Basic Photo Navigation Sync

**Setup:**
- Create an event with 3+ photos
- Open two browsers/tabs

**Steps:**
1. In Browser 1 (Admin):
   - Sign in as organizer
   - Go to event gallery
   - Click "Display gallery" button
   - Confirm you see the presenter view

2. In Browser 2 (Participant):
   - Visit the participant event link (e.g., `/e/{eventId}/gallery`)
   - Click on "Live Gallery" tab
   - You should see the first photo

3. Back in Browser 1:
   - Click "Next photo" button in presenter view
   - Observe the photo in the preview changes

4. Check Browser 2:
   - Within 1 second, the Live Gallery should update to show the same photo
   - Should show "LIVE" badge and photographer name

**Expected Result:** ✅ Photos sync in real-time between presenter and participant galleries

### Scenario 2: Multiple Photos Navigation

**Steps:**
1. Keep both windows from Scenario 1 open
2. In presenter view:
   - Click "Next" multiple times quickly
   - Use keyboard shortcuts: → (arrow right) or Space
3. Watch Live Gallery tab update to follow along

**Expected Result:** ✅ Multiple rapid transitions sync correctly (debouncing should prevent lag)

### Scenario 3: Slideshow Auto-play

**Steps:**
1. In presenter view:
   - Confirm slideshow is playing (play button is visible)
   - Set interval to 4 seconds
2. In Live Gallery tab:
   - Watch photos auto-advance every 4 seconds
   - Should match presenter's auto-play speed

**Expected Result:** ✅ Auto-play speed is synchronized

### Scenario 4: Paused Slideshow

**Steps:**
1. In presenter view:
   - Click play/pause button to pause slideshow
2. In Live Gallery:
   - Should stop auto-advancing
   - Should stay on current photo

**Expected Result:** ✅ Pause state synchronized

### Scenario 5: Grid View

**Steps:**
1. In presenter view:
   - Click "Grid" button to switch to grid view
2. In Live Gallery tab:
   - Should still be synced to current photo when in slideshow mode
   - If grid mode sync implemented, should see grid

**Expected Result:** ✅ Photo sync works in both modes

### Scenario 6: Multiple Participants

**Setup:**
- 2+ participant browsers/tabs

**Steps:**
1. Open presenter view in Browser 1
2. Open participant galleries in Browsers 2 and 3
3. Navigate photos in presenter
4. All participant galleries update simultaneously

**Expected Result:** ✅ All participants see the same photo in real-time

### Scenario 7: Join Mid-Presentation

**Setup:**
- Presenter is already showing photo #3

**Steps:**
1. New participant opens the event (hasn't been viewing)
2. Click on Live Gallery tab

**Expected Result:** ✅ New participant immediately sees photo #3 (not photo #1)

### Scenario 8: Presenter Closes Display

**Setup:**
- Presentation is active
- Participants are viewing Live Gallery

**Steps:**
1. In presenter view:
   - Click "Exit" button
2. In Live Gallery tabs:
   - Wait 5+ seconds
   - Slideshow should resume auto-advancing every 4 seconds

**Expected Result:** ✅ Auto-advance resumes when presenter disconnects

### Scenario 9: No Photos Edge Case

**Setup:**
- Event with 0 photos initially

**Steps:**
1. Open presenter and participant galleries
2. Add a photo to the event
3. Photo should appear in both views

**Expected Result:** ✅ Both views handle empty state gracefully

## Expected Behavior Summary

| Action | Participant Sees | Timing |
|--------|------------------|--------|
| Presenter changes photo | Photo updates | <1 second |
| Presenter pauses slideshow | Current photo stays | Immediate |
| Presenter plays slideshow | Photos auto-advance | Based on interval |
| Presenter changes interval | Auto-advance speed changes | Immediate |
| Participant joins mid-show | Current photo shown | <1 second |
| Presenter exits display | Auto-advance resumes | ~5 seconds (after timeout) |
| New photo uploaded | Shows in both views | ~5 seconds (photos refresh) |

## Debugging

### Photos not syncing?

1. **Check Realtime is enabled:**
   ```sql
   SELECT * FROM information_schema.tables 
   WHERE table_name='display_state';
   ```

2. **Check RLS policies:**
   - Open Supabase dashboard
   - Go to Table Editor → display_state
   - Check "RLS is on" indicator

3. **Monitor database:**
   - Open Supabase dashboard
   - Go to SQL Editor
   - Run: `SELECT * FROM display_state;`
   - Should show current event's display state

4. **Check browser console:**
   - Right-click → Inspect → Console tab
   - Look for Supabase errors

### Lag or delay?

1. **Check network tab:**
   - Open browser DevTools → Network tab
   - Look for Supabase messages
   - Should see real-time subscription active

2. **Monitor database writes:**
   - Display state updates should be ~500ms debounced
   - Check presenter console for timing

### Some participants see different photos?

1. **Check participant's eventId:**
   - Both should use same event
   - Check URL in both browsers

2. **Check Supabase connection:**
   - Participant may have stale cache
   - Hard refresh (Ctrl+Shift+R or Cmd+Shift+R)

## Performance Checks

### Database Write Performance
```sql
-- Check display_state updates frequency
SELECT COUNT(*) as updates_per_minute
FROM display_state
WHERE updated_at > now() - interval '1 minute';
```

Should typically be:
- If presenter idle: 0 updates
- If presenter navigating: ~1-2 updates per navigation
- Never more than 1 per 500ms (debounce active)

### Network Usage
Monitor with browser DevTools → Network tab:
- Should see WebSocket connection for Realtime
- After each photo change, one WebSocket message per subscriber
- No excessive polling or repeated connections

## Automated Tests

Run the test suite:
```bash
cd frontend
npm test -- src/lib/useDisplaySync.test.ts
```

## Troubleshooting Commands

```bash
# Check if display_state table exists
psql -U postgres -d your_db -c "SELECT * FROM public.display_state LIMIT 5;"

# Check Realtime is enabled
psql -U postgres -d your_db -c "SELECT relname FROM pg_class WHERE relname='display_state';"

# Monitor RLS policies
psql -U postgres -d your_db -c "SELECT * FROM pg_policies WHERE tablename='display_state';"

# Check browser Realtime connection
# In browser console: 
// You should see a supabase.channel() connection established
```

## Success Criteria

Feature is working correctly when:
- ✅ Presenter navigates photos
- ✅ Participant Live Gallery updates within 1 second
- ✅ All participants see the same photo
- ✅ New participants joining mid-presentation see current photo
- ✅ Performance is smooth (no stuttering/delays)
- ✅ No excessive database writes (debounced)
- ✅ Works across different browsers/devices
- ✅ Gracefully handles disconnects

## Notes

- Syncing uses Supabase Realtime, not BroadcastChannel (which only works within same browser)
- 500ms debounce prevents excessive writes when navigating rapidly
- Participant auto-advance is 4 seconds (independent of presenter interval)
- System falls back to auto-advance if presenter disconnects
