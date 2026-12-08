# Live Gallery Display Sync Feature

## Overview
This feature enables real-time synchronization between the admin/organizer's presentation display screen (`/display`) and participants' live gallery tabs. When an admin or organizer navigates to a different photo, all participants viewing the live gallery see the same photo in real-time.

## Architecture

### Components

1. **Display State Table** (`public.display_state`)
   - Stores the current photo being displayed for each event
   - Columns:
     - `id`: UUID primary key
     - `event_id`: Reference to the event (unique)
     - `current_photo_id`: The currently displayed photo
     - `view`: "slideshow" or "grid"
     - `playing`: Whether slideshow is playing
     - `interval_ms`: Slideshow interval in milliseconds
     - `updated_at`: Last update timestamp
   - Realtime enabled for all users to subscribe

2. **Frontend Hooks**

   **`useDisplaySync(eventId, state)`**
   - Used by the presenter view (`/display/[eventId]`)
   - Syncs the current display state to Supabase
   - Debounced at 500ms to avoid excessive writes
   - Called with:
     - `currentPhotoId`: The photo currently being shown
     - `view`: "slideshow" or "grid"
     - `playing`: Whether slideshow is auto-advancing
     - `intervalMs`: Time between photo transitions

   **`useDisplayListener(eventId, onStateChange)`**
   - Used by the participant live gallery (`/e/[eventId]/gallery?view=live`)
   - Subscribes to real-time updates via Supabase Realtime
   - Initial fetch to get current state
   - Triggers callback when state changes

3. **Updated Components**

   **Presenter View** (`/display/[eventId]`)
   - Now calls `useDisplaySync` to broadcast changes
   - Existing BroadcastChannel functionality preserved for audience screen

   **LiveSlideshow Component**
   - Now listens to display state via `useDisplayListener`
   - If presenter is controlling display, synchronizes to their current photo
   - If no presenter, auto-advances every 4 seconds (original behavior)
   - Updates photo index when presenter changes photos

## Data Flow

### Admin Changes Photo
1. Admin clicks "Next" in presentation view
2. `setPos` updates the presentation state
3. `useDisplaySync` hook detects changes (via dependency array)
4. Debounce timer (500ms) starts
5. Display state upserted to `display_state` table
6. Supabase Realtime broadcasts update

### Participant Sees Update
1. Supabase Realtime subscription receives update
2. `useDisplayListener` callback triggered with new state
3. `LiveSlideshow` component updates local state
4. Photo index calculated based on `currentPhotoId`
5. UI re-renders with new photo

## Security

- **Read Access**: Public (anyone can see current display)
  - Needed so participants can view without authentication
  - `display_state` has minimal data (no sensitive info)

- **Write Access**: Organizers only
  - Verified by Supabase RLS policies
  - Only the event organizer can update their event's display state

- **Realtime Subscriptions**: 
  - Row-level filters ensure only relevant events are subscribed to
  - Each user only receives updates for the specific event

## Migration

File: `supabase/migrations/20261209012800_display_state_sync.sql`

Creates:
- `display_state` table with RLS policies
- Indexes for performance
- Realtime enablement

Apply with:
```bash
supabase migration up
```

## Usage

### For Admins/Organizers
No code changes needed - the presenter view automatically syncs when changes are made.

### For Participants
No code changes needed - when they open the Live Gallery tab, they automatically see what the presenter is showing.

## Testing

### Manual Testing
1. Open admin gallery and click "Display gallery"
2. In a separate tab/window, go to the event participant link
3. Click on "Live Gallery" tab
4. Navigate photos in the presenter view
5. Watch the Live Gallery tab update in real-time

### Edge Cases Handled
- Presenter navigates faster than sync interval (500ms debounce)
- No photos yet (currentPhotoId is null)
- Photo list changes (new photos added)
- Participant joins mid-presentation
- Presenter closes display screen (sync stops, gallery goes back to auto-advance)
- Network latency (async updates don't block UI)

## Performance

- **Debouncing**: 500ms debounce prevents excessive database writes
- **Realtime Subscriptions**: Only active when user is on Live Gallery tab
- **Lazy Loading**: Supabase Realtime connection established only when needed
- **Memory**: Minimal state stored in component

## Future Enhancements

1. **Display Session Tracking**: Track active presenters to show "X is presenting" indicator
2. **Photo Metadata**: Include photo duration, next photo preview
3. **Grid Mode Sync**: Also sync grid view changes
4. **Presenter Indicators**: Show which participants are online
5. **Admin Dashboard**: View all active presentations and participant engagement

## Files Modified

1. `frontend/src/lib/useDisplaySync.ts` - NEW: Sync hooks
2. `frontend/src/app/display/[eventId]/page.tsx` - Updated presenter to call useDisplaySync
3. `frontend/src/components/LiveSlideshow.tsx` - Updated to listen to display state
4. `supabase/migrations/20261209012800_display_state_sync.sql` - NEW: Database schema

## Troubleshooting

### Live Gallery not updating
1. Check Supabase Realtime is enabled on `display_state` table
2. Verify RLS policies are correct
3. Check browser console for errors
4. Verify `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are set

### Excessive database writes
1. Confirm 500ms debounce is working in `useDisplaySync`
2. Check for missing dependency array in presenter useEffect

### Photos not syncing correctly
1. Ensure `currentPhotoId` matches actual photo IDs in database
2. Verify photo list is populated before sync
3. Check participant has access to view the event
