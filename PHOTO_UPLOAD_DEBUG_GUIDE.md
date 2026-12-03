# Photo Upload Feature - Debugging Guide

## Recent Fixes Applied

### 1. **CORS Support** ✅
- **Issue**: Frontend was unable to send photo uploads to the backend due to Cross-Origin Resource Sharing (CORS) restrictions
- **Solution**: Added `cors` middleware to the Express backend
- **Impact**: This was likely the main cause of "Your photo didn't upload" errors

### 2. **Enhanced Error Logging** ✅
- Added detailed console logging to the photo upload endpoint to help diagnose failures
- Logs now show:
  - Event fetch errors
  - Participant lookup errors
  - Storage upload errors
  - Database record creation errors

### 3. **Improved Frontend Error Reporting** ✅
- Frontend now logs the actual error details when photo upload fails
- Check browser console for detailed error information

## How to Test Photo Upload

### Prerequisites
1. **Event must be "ongoing"**: The event's current time must be between `start_at` and `end_at`
   - Use times far in the future (e.g., 2027-01-01)
   - For testing, create an event that starts immediately

2. **Participant must be registered**: User must have successfully joined the event
   - Join via `/e/{eventId}` and complete the participant registration flow

3. **Backend must be running**: Deploy or run locally
   - Local: `npm run dev` from backend directory
   - Deployment: Check Render deployment status

### Testing Steps

1. **Join an Event**
   - Navigate to event share link
   - Enter email and name
   - Click "Join"

2. **Take a Photo**
   - Click camera button
   - Use mock camera to capture a photo
   - Verify photo preview shows

3. **Share Photo**
   - Click "Share Photo"
   - Optionally enable "Share anonymously"
   - Click "Share Photo" button

### Verification

#### Backend Verification
1. Check health endpoints:
   ```bash
   curl https://your-backend.com/health
   curl https://your-backend.com/health/db
   curl https://your-backend.com/health/supabase
   ```

2. Check server logs for detailed error information:
   - Event fetch errors
   - Participant lookup failures
   - Storage upload errors
   - Database insertion errors

#### Supabase Verification
1. **Storage Bucket**: Verify `event-photos` bucket exists
   - Go to Supabase console
   - Check Storage > event-photos
   - Verify bucket is public or has proper access rules

2. **Database Records**: Verify data after upload attempt
   - Check `events` table for event status = 'ongoing'
   - Check `participants` table for user's email
   - Check `photos` table for new photo records

#### Frontend Verification
1. Open browser DevTools (F12)
2. Go to Console tab
3. Try uploading a photo
4. Look for detailed error messages from the API request

## Common Issues and Solutions

### Issue: "Your photo didn't upload. Check your connection and try again"

#### Possible Cause 1: Event is not "ongoing"
- **Check**: Event's `start_at` <= now <= `end_at`
- **Fix**: Create a new event with times that bracket the current moment
- **Example**: 
  ```
  startAt: 2024-01-01T10:00:00.000Z
  endAt: 2027-01-01T10:00:00.000Z
  ```

#### Possible Cause 2: Participant not registered
- **Check**: Browser console shows "403 Forbidden" or "You must be registered for this event"
- **Fix**: User must complete join flow before uploading
- **Backend Logs**: Will show "Participant not found for email: ..."

#### Possible Cause 3: Storage bucket not configured
- **Check**: Backend logs show Supabase storage upload errors
- **Fix**: Verify `event-photos` bucket exists in Supabase
- **Solution**: Create the bucket if it doesn't exist

#### Possible Cause 4: CORS still issues
- **Check**: Browser DevTools Network tab shows CORS error
- **Fix**: Ensure CORS middleware is enabled
- **Verify**: Backend app.ts has `app.use(cors())`

#### Possible Cause 5: Supabase connection issues
- **Check**: Backend logs show Supabase auth errors
- **Fix**: Verify Supabase credentials in backend .env
- **Test**: Run `npm run dev` and check for connection errors

## Browser Console Debugging

When a photo upload fails:

1. Open DevTools (F12)
2. Go to Console tab
3. Look for logs like:
   ```
   Photo upload failed: Error: Request to /events/{eventId}/photos failed with status 403
   ```

4. Go to Network tab
5. Find the failed POST request to `/events/{eventId}/photos`
6. Click it and check:
   - **Status**: Should be 201 for success
   - **Response**: Will contain error details
   - **Headers**: Verify `Authorization: Bearer {token}` is present

## Deployment Checklist

Before deploying to production:

- [ ] CORS is configured correctly
- [ ] Backend environment variables are set:
  - `SUPABASE_URL`
  - `SUPABASE_PUBLISHABLE_KEY`
  - `DATABASE_URL`
  - `PORT`

- [ ] Frontend environment variables are set:
  - `NEXT_PUBLIC_API_URL=https://your-backend.com`
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

- [ ] Supabase storage bucket `event-photos` exists

- [ ] Database migrations have been applied:
  - `20261122150000_initial_schema.sql`
  - `20261128120000_unverified_participant_attendance.sql`

- [ ] Events are created with correct time ranges

## Related Files

- Backend upload handler: `/backend/src/controllers/photoController.ts`
- Frontend upload client: `/frontend/src/lib/api.ts`
- Share page: `/frontend/src/app/e/[eventId]/share/page.tsx`
- Express app setup: `/backend/src/app.ts`
- Auth service: `/backend/src/authService.ts`
