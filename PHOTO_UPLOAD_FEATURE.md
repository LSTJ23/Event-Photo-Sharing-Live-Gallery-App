# Photo Upload Feature Implementation

## Overview

The photo upload feature has been successfully implemented for the Event Photo Sharing Live Gallery App. This feature allows participants to:

1. Take photos directly through the app camera
2. Select photos from their device gallery
3. Preview and edit photo settings (anonymous/non-anonymous)
4. Upload photos to Supabase Storage with database tracking
5. View uploaded photos in the event gallery in real-time

## Architecture

### Frontend Changes

#### Modified Files:
- **`frontend/src/lib/api.ts`**: Added authentication token to photo upload requests
  - Updated `uploadPhoto()` to include Bearer token in Authorization header
  - Helper function `getAuthHeader()` retrieves current user's access token from Supabase Auth

#### How It Works:
1. Camera component (`e/[eventId]/camera/page.tsx`) captures photos via device camera or file selection
2. Photo preview page (`e/[eventId]/preview/page.tsx`) displays preview before sharing
3. Share page (`e/[eventId]/share/page.tsx`) handles anonymous setting and triggers upload
4. Upload sends authenticated request with multipart form data:
   - `photo`: Image blob
   - `anonymous`: Boolean flag
   - `Authorization: Bearer {token}`: User session token

### Backend Changes

#### New Files:
- **`backend/src/controllers/photoController.ts`**: Main photo handling logic
  - `uploadPhoto()`: POST handler for photo uploads
  - `listPhotos()`: GET handler to retrieve event photos
  - `deletePhoto()`: DELETE handler to remove photos (marks as removed)
  - `setPhotoHidden()`: PATCH handler to hide/show photos

#### Modified Files:
- **`backend/src/app.ts`**: 
  - Added multer middleware for file uploads (50MB limit, image files only)
  - Registered photo routes:
    - `GET /events/:eventId/photos`
    - `POST /events/:eventId/photos`
    - `DELETE /events/:eventId/photos/:photoId`
    - `PATCH /events/:eventId/photos/:photoId`

- **`backend/package.json`**: Added dependencies
  - `multer@^1.4.5-lts.1`: File upload handling
  - `@types/multer@^1.4.11`: TypeScript types

#### Database Integration:
Photos are stored using the existing schema:
- **`photos` table**: Stores photo metadata
  - `id`: UUID primary key
  - `event_id`: Foreign key to events
  - `participant_id`: Foreign key to participants
  - `is_anonymous`: Boolean flag for anonymous uploads
  - `storage_path`: Path in Supabase Storage
  - `mime_type`: Image MIME type
  - `file_size_bytes`: File size for validation
  - `width`, `height`: Image dimensions
  - `status`: "visible", "hidden", or "removed"
  - `uploaded_at`: Timestamp

- **`participants` table**: Links users to events
  - Participants are identified by email
  - Upload validates participant membership before saving

#### Storage Integration:
Photos are stored in Supabase Storage bucket `event-photos`:
- Path format: `events/{eventId}/{timestamp}-{random}.{ext}`
- Files are cached for 1 year (31536000 seconds)
- Public URLs are generated for display

### Database Migration

#### New File:
- **`supabase/migrations/20261203120000_photo_storage.sql`**: Sets up storage bucket and policies
  - Creates `event-photos` bucket
  - Enables RLS on storage.objects
  - Policies:
    - Public can view photos via signed URLs
    - Authenticated participants can upload
    - Service role can manage all photos

## Workflow

### Upload Flow

1. **Camera Page**: User takes photo or selects from device
2. **Preview Page**: Photo is displayed with confirmation
3. **Share Page**: User chooses anonymous setting and submits
4. **Backend Processing**:
   - Authenticates user via Bearer token
   - Validates event exists and is "ongoing"
   - Verifies user is registered participant (via email)
   - Uploads image to Supabase Storage
   - Creates database record with metadata
   - Generates public URL
   - Returns photo data to frontend
5. **Frontend Confirmation**: Shows success message and returns to gallery/camera

### Participant Validation

The system validates that the participant uploading the photo is registered for the specific event:

1. User authenticates with token (email, name, user ID)
2. Backend looks up participant by `event_id` and `email` 
3. Upload is rejected if participant not found (403 error)
4. Photo is associated with the participant's record

This ensures:
- Only registered participants can upload photos
- Photos are linked to the correct participant
- Event organizers can track who uploaded what

### Gallery Display

The `listPhotos()` endpoint:
1. Retrieves all photos with `status = "visible"` for the event
2. Fetches participant names for non-anonymous photos
3. Generates public URLs from storage paths
4. Returns sorted by upload time (newest first)
5. Optionally includes hidden photos for admin/organizer (future enhancement)

## Security Features

1. **Authentication**: All uploads require valid Bearer token
2. **Participant Verification**: Only registered event participants can upload
3. **File Type Validation**: Only image files accepted (checked by MIME type)
4. **File Size Limits**: 50MB max per image
5. **Event Status Check**: Photos only accepted during "ongoing" events
6. **Storage RLS**: Row-level security on storage objects
7. **Status Tracking**: Photos can be hidden or marked as removed without deletion

## Configuration

### Environment Variables

Backend requires:
- `SUPABASE_URL`: Supabase project URL
- `SUPABASE_SECRET_KEY`: Server-side secret key
- `SUPABASE_PUBLISHABLE_KEY`: Public key for auth

Frontend requires:
- `NEXT_PUBLIC_SUPABASE_URL`: Public Supabase URL
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: Public auth key
- `NEXT_PUBLIC_API_URL`: Backend API URL (optional for mock mode)

### Multer Configuration

```typescript
{
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },  // 50MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  }
}
```

## API Endpoints

### POST /events/:eventId/photos
Upload a new photo

**Request:**
- Headers: `Authorization: Bearer {token}`
- Body (multipart form-data):
  - `photo`: Image file (required)
  - `anonymous`: "true" | "false" (optional, defaults to false)

**Response (201 Created):**
```json
{
  "id": "uuid",
  "eventId": "uuid",
  "url": "https://...",
  "sharedBy": "Name" | "Anonymous",
  "createdAt": "2026-12-03T12:38:17Z",
  "hidden": false
}
```

### GET /events/:eventId/photos
List event photos

**Query Parameters:**
- `includeHidden`: "true" | "false" (optional, for admin/organizer)

**Response (200 OK):**
```json
[
  {
    "id": "uuid",
    "eventId": "uuid",
    "url": "https://...",
    "sharedBy": "Name",
    "createdAt": "2026-12-03T12:38:17Z",
    "hidden": false
  }
]
```

### DELETE /events/:eventId/photos/:photoId
Remove a photo (admin only)

**Request:**
- Headers: `Authorization: Bearer {token}`

**Response (204 No Content)**

### PATCH /events/:eventId/photos/:photoId
Hide or show a photo (admin only)

**Request:**
- Headers: `Authorization: Bearer {token}`
- Body:
```json
{
  "hidden": true | false
}
```

**Response (204 No Content)**

## Error Handling

| Status | Error | Scenario |
|--------|-------|----------|
| 400 | "No photo file provided" | Missing file in upload |
| 400 | "File must be an image" | Wrong file type |
| 400 | "Invalid hidden value" | Invalid boolean for PATCH |
| 401 | "Please sign in" | Missing/invalid auth token |
| 403 | "Event is not currently accepting photos" | Event not ongoing |
| 403 | "You must be registered for this event" | Participant not found |
| 404 | "Event not found" | Invalid event ID |
| 404 | "Photo not found" | Invalid photo ID |
| 410 | "Photo already removed" | Attempt to delete removed photo |
| 500 | "Photo service temporarily unavailable" | Server error |

## Testing

Backend tests pass successfully:
- 154 tests passed
- 10 tests skipped (integration tests)
- All linting checks pass

### Running Tests:
```bash
cd backend
npm test
```

### Building:
```bash
npm run build      # TypeScript compilation
npm run lint       # ESLint checks
```

## Future Enhancements

1. **Image Processing**: Add image resizing/compression before storage
2. **Metadata Extraction**: Extract EXIF data (location, camera info)
3. **Photo Likes**: Implement like/favorite functionality
4. **Photo Commenting**: Add comments to photos
5. **Photo Moderation**: Enhanced reporting and moderation tools
6. **Batch Operations**: Allow bulk delete/hide operations
7. **Photo Sharing**: Direct sharing via social media or email
8. **Advanced Search**: Search photos by participant, date range
9. **Image Optimization**: WebP conversion, CDN integration
10. **Rate Limiting**: Prevent abuse with upload rate limits

## Deployment Notes

1. **Apply Migrations**: Run Supabase migrations before deploying backend
2. **Storage Bucket**: Ensure `event-photos` bucket exists in Supabase
3. **Environment Variables**: Set all required env vars in both backend and frontend
4. **Firebase/Supabase Config**: Ensure RLS policies are properly set
5. **CORS**: Configure CORS headers if accessing storage from different domain
6. **File Size**: Adjust multer limits based on infrastructure constraints

## Troubleshooting

### "Event not currently accepting photos"
- Event status must be "ongoing"
- Check event start/end times in database
- Event status is updated by `refresh_event_statuses()` scheduled job

### "You must be registered for this event"
- User must join event before uploading
- Participant record must exist with matching email
- Check `participants` table for user's email and event

### Upload fails silently
- Check browser console for auth errors
- Verify Bearer token is valid
- Check network tab for 4xx/5xx responses
- Ensure Supabase storage bucket is accessible

### Photos not appearing in gallery
- Verify photo status is "visible" (not "hidden" or "removed")
- Check participant name is correct for non-anonymous photos
- Storage URL should be publicly accessible
- Clear browser cache

## Related Documentation

- [Supabase Storage Documentation](https://supabase.com/docs/guides/storage)
- [Express Multer Documentation](https://expressjs.com/en/resources/middleware/multer.html)
- [Next.js File Upload Guide](https://nextjs.org/docs)
- [Event Photo Sharing App Architecture](../README.md)
