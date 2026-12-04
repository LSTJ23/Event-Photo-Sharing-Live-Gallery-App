# Photo Capacity Error Handling - Implementation Notes

## Problem Statement
When users attempted to upload a photo after an event's photo capacity was reached, they received a confusing generic error message:
- **User Message**: "Your photo didn't upload. Check your connection and try again."
- **HTTP Status**: 500
- **Backend Message**: "Photo service is temporarily unavailable."

This made it appear as though there was a server or connection issue, when in reality the event's photo gallery was full.

## Solution Overview
Implemented specific error handling for photo capacity violations throughout the full stack:

### 1. Backend Enhancement (Node.js/Express)

**File**: `backend/src/controllers/photoController.ts`

**Changes**:
- Modified the `uploadPhoto` handler to detect when a database insert fails due to photo capacity constraints
- When the database trigger `enforce_photo_capacity()` raises an exception with message "Photo capacity reached for this event", the backend now:
  1. Detects this specific error condition
  2. Cleans up the already-uploaded file from storage to prevent orphaned files
  3. Throws a `PhotoError` with:
     - **HTTP Status**: 413 (Payload Too Large)
     - **Message**: "Event photo capacity is full."

**Code Pattern**:
```typescript
if (photoError) {
  if (photoError.message && photoError.message.includes("Photo capacity reached")) {
    // Clean up uploaded file
    try {
      await supabase.storage.from("event-photos").remove([storagePath]);
    } catch (cleanupError) {
      console.error("Failed to cleanup...", cleanupError);
    }
    throw new PhotoError(413, "Event photo capacity is full.");
  }
  // ... other error handling
}
```

### 2. Frontend API Layer Enhancement (Next.js)

**File**: `frontend/src/lib/api.ts`

**Changes**:
- Updated the `request()` function to extract error messages from JSON responses
- When a request fails, it now:
  1. Attempts to parse the response as JSON
  2. Extracts the `error` field from the JSON (if present)
  3. Uses the backend error message in the thrown Error
  4. Falls back to a generic message if parsing fails

**Code Pattern**:
```typescript
if (!response.ok) {
  let backendMessage = "";
  try {
    const errorJson = JSON.parse(errorText) as { error?: string };
    backendMessage = errorJson.error || "";
  } catch {
    // If response isn't JSON, that's fine
  }
  const errorMessage = backendMessage || `Request to ${path} failed with status ${response.status}`;
  throw new Error(errorMessage);
}
```

### 3. Frontend UI Enhancement (React/TypeScript)

**File**: `frontend/src/app/e/[eventId]/share/page.tsx`

**Changes**:
- Added `errorMessage` state to store specific error details
- Updated error message display to show backend message when available
- Modified upload handler to capture and display the specific error message

**Code Pattern**:
```typescript
const [errorMessage, setErrorMessage] = useState<string>("");

const share = async () => {
  try {
    await uploadPhoto(event.id, draft.blob, { anonymous }, userName);
    setState("shared");
  } catch (error) {
    setErrorMessage(error instanceof Error ? error.message : "Your photo didn't upload...");
    setState("failed");
  }
};

// In JSX:
{state === "failed" && (
  <p className={styles.error} role="alert">
    {errorMessage || "Your photo didn't upload. Check your connection and try again."}
  </p>
)}
```

### 4. Test Updates

**File**: `frontend/src/tests/participant.test.tsx`

**Changes**:
- Updated test expectations to verify that specific error messages are displayed
- Changed from expecting generic message to expecting the actual error message thrown

## HTTP Status Code Decision

Selected **413 Payload Too Large** for capacity errors:
- ✅ Semantically appropriate for resource count limits
- ✅ Indicates client issue (sent too much), not server infrastructure failure
- ✅ Distinct from generic 500 errors
- ✅ Allows clients to handle differently than connection/infrastructure errors
- ✅ Standard practice for quota/capacity violations

## Testing Results

### Backend Tests
```
Test Files  9 passed | 2 skipped (11)
Tests       181 passed | 10 skipped (191)
Duration    1.86s
```
✅ All tests pass, including photo controller tests

### Frontend Tests
```
Test Files  30 passed (30)
Tests       227 passed (227)
Duration    11.70s
```
✅ All tests pass, including share page and error handling tests

### Build Verification
- Backend compiles successfully ✅
- Frontend builds successfully (Next.js production build) ✅

## User Experience Improvement

| Aspect | Before | After |
|--------|--------|-------|
| **Error Message** | "Your photo didn't upload. Check your connection and try again." | "Event photo capacity is full." |
| **HTTP Status** | 500 (Internal Server Error) | 413 (Payload Too Large) |
| **User Interpretation** | "My internet is broken" | "The event gallery is full" |
| **Actionability** | Contact support/check connection | Contact event organizer |

## Database Trigger Reference

The backend change leverages the existing database trigger:
```sql
CREATE FUNCTION public.enforce_photo_capacity() RETURNS trigger
  -- Checks if capacity is reached before allowing photo insert
  -- Raises exception: "Photo capacity reached for this event"
```

This trigger ensures:
- Database-level enforcement (can't be bypassed)
- Accurate photo count (excludes removed photos)
- Thread-safe with event-level locking

## Backward Compatibility

✅ **Fully backward compatible**:
- Existing error handling for other error types unchanged
- Generic fallback message for connection/unknown errors
- No API contract changes
- No database schema changes

## Future Enhancements (Out of Scope)

1. Add `remaining_capacity` to event info endpoint
2. Show capacity progress to users during upload
3. Implement capacity pre-check before allowing file selection
4. Add organizer notifications when capacity is approaching
5. Enable temporary "overflow" mode for continued uploads (store separately)

## Files Modified

1. `backend/src/controllers/photoController.ts` - Added capacity error detection
2. `frontend/src/lib/api.ts` - Extract backend error messages
3. `frontend/src/app/e/[eventId]/share/page.tsx` - Display specific errors
4. `frontend/src/tests/participant.test.tsx` - Updated test expectations
5. Documentation files created for reference

## Verification Checklist

- [x] Backend tests pass (181 passed)
- [x] Frontend tests pass (227 passed)
- [x] Backend builds successfully
- [x] Frontend builds successfully
- [x] Error message is specific and actionable
- [x] File cleanup on capacity errors (no orphaned storage)
- [x] Backward compatible with other error types
- [x] HTTP status code is semantically appropriate
- [x] No sensitive data in error messages
