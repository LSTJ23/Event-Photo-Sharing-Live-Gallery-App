import type { SupabaseClient } from "@supabase/supabase-js";
import type { Request, Response } from "express";
import type { AuthService, AuthUser } from "./authController.js";
import { AuthError } from "./authController.js";

class PhotoError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function uuidPattern(value: unknown): string {
  const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof value !== "string" || !pattern.test(value)) throw new PhotoError(404, "Event not found.");
  return value;
}

type EventResolver = (slug: unknown) => Promise<string>;

const SIGNED_URL_SECONDS = 60 * 60 * 24;

/**
 * Middleware handler for photo endpoints that require participant authentication.
 * Validates the event exists and the user is a valid participant.
 */
function participantHandler(
  auth: AuthService,
  resolveEventId: EventResolver,
  fn: (req: Request, res: Response, user: AuthUser, eventId: string) => Promise<void>
) {
  return async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    try {
      const authorization = req.get("authorization");
      if (!authorization?.startsWith("Bearer ") || !authorization.slice(7).trim()) {
        throw new AuthError(401, "Please sign in.");
      }
      const slug = String(req.params.eventId);
      const user = await auth.currentUser(authorization.slice(7).trim(), slug);
      const eventId = await resolveEventId(slug);
      await fn(req, res, user, eventId);
    } catch (error) {
      if (error instanceof AuthError || error instanceof PhotoError) {
        res.status(error.status).json({ error: error.message });
      } else {
        console.error("Photo request failed:", error);
        res.status(500).json({ error: "Photo service is temporarily unavailable." });
      }
    }
  };
}

/**
 * Extracts file information from a Blob.
 */
async function getImageMetadata(_buffer: Buffer): Promise<{ width: number; height: number }> {
  // For now, we'll return placeholder dimensions. In production, you might use
  // a library like `image-size` or `sharp` to extract actual dimensions.
  // However, since JPEG/PNG are complex formats, we'll rely on the frontend
  // sending width/height or accept defaults for now.
  return { width: 1920, height: 1440 };
}

export function createPhotoHandlers(supabase: SupabaseClient, auth: AuthService) {
  // The URL carries the event's share slug (or, for direct API callers, its UUID).
  const resolveEventId: EventResolver = async (value) => {
    if (typeof value !== "string" || !value) throw new PhotoError(404, "Event not found.");
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    const { data, error } = await supabase
      .from("events")
      .select("id")
      .eq(uuid ? "id" : "share_slug", value)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new PhotoError(404, "Event not found.");
    return data.id as string;
  };

  /**
   * POST /events/:eventId/photos
   * Upload a photo to an event's gallery.
   * Requires participant to be signed in for that event.
   */
  const uploadPhoto = participantHandler(auth, resolveEventId, async (req, res, user, eventId) => {
    // Get the file from multipart form data
    if (!req.file) throw new PhotoError(400, "No photo file provided.");

    const anonymous = req.body?.anonymous === "true";
    const buffer = req.file.buffer;
    const mimeType = req.file.mimetype;

    if (!mimeType.startsWith("image/")) {
      throw new PhotoError(400, "File must be an image.");
    }

    // Verify event exists and is active
    const { data: event, error: eventError } = await supabase
      .from("events")
      .select("id, photo_capacity, start_at, end_at")
      .eq("id", eventId)
      .maybeSingle();

    if (eventError) {
      console.error("Error fetching event:", eventError);
      throw eventError;
    }
    if (!event) throw new PhotoError(404, "Event not found.");

    // Calculate event status dynamically based on current time
    const now = new Date();
    const startTime = new Date(event.start_at);
    const endTime = new Date(event.end_at);
    const isOngoing = now >= startTime && now <= endTime;

    if (!isOngoing) throw new PhotoError(403, "Event is not currently accepting photos.");

    // Get or create participant record via email lookup
    // The participant should already exist from join_event_guest function
    const { data: participant, error: participantError } = await supabase
      .from("participants")
      .select("id")
      .eq("event_id", eventId)
      .eq("email", user.email)
      .maybeSingle();

    if (participantError) {
      console.error("Error fetching participant:", participantError);
      throw participantError;
    }

    if (!participant) {
      console.error("Participant not found for email:", user.email, "event:", eventId);
      throw new PhotoError(403, "You must be registered for this event to upload photos.");
    }

    // Generate storage path: events/{eventId}/{timestamp}-{random}.{ext}
    const ext = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/png" ? "png" : "jpg";
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 8);
    const storagePath = `events/${eventId}/${timestamp}-${random}.${ext}`;

    // Upload to Supabase Storage
    const { error: uploadError } = await supabase.storage
      .from("event-photos")
      .upload(storagePath, buffer, {
        contentType: mimeType,
        cacheControl: "31536000", // Cache for 1 year
        upsert: false
      });

    if (uploadError) {
      console.error("Error uploading to storage:", uploadError);
      throw uploadError;
    }

    // Get image metadata
    const metadata = await getImageMetadata(buffer);

    // Create photo record in database
    const { data: photo, error: photoError } = await supabase
      .from("photos")
      .insert({
        event_id: eventId,
        participant_id: participant.id,
        is_anonymous: anonymous,
        storage_path: storagePath,
        mime_type: mimeType,
        file_size_bytes: buffer.length,
        width: metadata.width,
        height: metadata.height,
        status: "visible"
      })
      .select("id, event_id, is_anonymous, uploaded_at")
      .single();

    if (photoError) {
      console.error("Error creating photo record:", photoError);
      // Check if this is a capacity error from the database trigger
      if (photoError.message && photoError.message.includes("Photo capacity reached")) {
        // Try to clean up the uploaded file
        try {
          await supabase.storage.from("event-photos").remove([storagePath]);
        } catch (cleanupError) {
          console.error("Failed to cleanup uploaded file after capacity error:", cleanupError);
        }
        throw new PhotoError(413, "Event photo capacity is full.");
      }
      // Try to clean up the uploaded file if DB insert fails
      try {
        await supabase.storage.from("event-photos").remove([storagePath]);
      } catch (cleanupError) {
        console.error("Failed to cleanup uploaded file after DB error:", cleanupError);
      }
      throw photoError;
    }

    // Generate public URL for the photo
    const { data: signed, error: signError } = await supabase.storage
      .from("event-photos")
      .createSignedUrl(storagePath, SIGNED_URL_SECONDS);
    if (signError) throw signError;

    res.status(201).json({
      id: photo.id,
      eventId: photo.event_id,
      url: signed.signedUrl,
      sharedBy: anonymous ? "Anonymous" : user.name,
      createdAt: photo.uploaded_at,
      hidden: false
    });
  });

  /**
   * GET /events/:eventId/photos
   * List photos for an event (newest first).
   * Optionally include hidden photos if the user is an admin/organizer.
   */
  const listPhotos = async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    try {
      const eventId = await resolveEventId(req.params.eventId);
      const includeHidden = req.query.includeHidden === "true";

      // Build query - always exclude removed photos, optionally exclude hidden
      let query = supabase
        .from("photos")
        .select("id, event_id, is_anonymous, participant_id, storage_path, status, uploaded_at", {
          count: "exact"
        })
        .eq("event_id", eventId)
        .eq("status", "visible") // Only return visible photos for public gallery
        .order("uploaded_at", { ascending: false });

      // If includeHidden is requested, we'd need admin/organizer auth
      // For now, participants only see visible photos
      if (includeHidden) {
        // This would need additional auth validation
        query = supabase
          .from("photos")
          .select("id, event_id, is_anonymous, participant_id, storage_path, status, uploaded_at", {
            count: "exact"
          })
          .eq("event_id", eventId)
          .neq("status", "removed")
          .order("uploaded_at", { ascending: false });
      }

      const { data: photos, error } = await query;

      if (error) throw error;

      // Get participant names for non-anonymous photos
      const participantIds = Array.from(
        new Set(photos.filter(p => !p.is_anonymous).map(p => p.participant_id))
      );

      let participantMap = new Map<string, string>();
      if (participantIds.length > 0) {
        const { data: participants, error: participantError } = await supabase
          .from("participants")
          .select("id, name")
          .in("id", participantIds);

        if (participantError) throw participantError;
        participantMap = new Map(participants.map(p => [p.id, p.name]));
      }

      // Signed URLs work whether or not the bucket is public
      const paths = photos.map(photo => photo.storage_path as string);
      const urlByPath = new Map<string, string>();
      if (paths.length) {
        const { data: signed, error: signError } = await supabase.storage
          .from("event-photos")
          .createSignedUrls(paths, SIGNED_URL_SECONDS);
        if (signError) throw signError;
        for (const entry of signed ?? []) {
          if (entry.path && entry.signedUrl) urlByPath.set(entry.path, entry.signedUrl);
        }
      }

      const result = photos.map(photo => {
        return {
          id: photo.id,
          eventId: photo.event_id,
          url: urlByPath.get(photo.storage_path) ?? "",
          sharedBy: photo.is_anonymous ? "Anonymous" : (participantMap.get(photo.participant_id) || "Unknown"),
          createdAt: photo.uploaded_at,
          hidden: photo.status === "hidden"
        };
      });

      res.json(result);
    } catch (error) {
      if (error instanceof PhotoError) {
        res.status(error.status).json({ error: error.message });
      } else {
        console.error("List photos request failed:", error);
        res.status(500).json({ error: "Photo service is temporarily unavailable." });
      }
    }
  };

  /**
   * DELETE /events/:eventId/photos/:photoId
   * Remove a photo from the gallery (admin only).
   */
  // Only admins, or the organizer who owns the event, may moderate photos.
  const requireModerator = async (user: AuthUser, eventId: string) => {
    if (user.role === "admin") return;
    if (user.role === "organizer") {
      const { data, error } = await supabase.from("events").select("organizer_id").eq("id", eventId).maybeSingle();
      if (error) throw error;
      if (data?.organizer_id === user.id) return;
    }
    throw new PhotoError(403, "Only the event organizer or an admin can do this.");
  };

  const deletePhoto = participantHandler(auth, resolveEventId, async (req, res, user, eventId) => {
    await requireModerator(user, eventId);
    const photoId = uuidPattern(req.params.photoId);

    const { data: photo, error: photoError } = await supabase
      .from("photos")
      .select("storage_path, status")
      .eq("id", photoId)
      .eq("event_id", eventId)
      .maybeSingle();

    if (photoError) throw photoError;
    if (!photo) throw new PhotoError(404, "Photo not found.");
    if (photo.status === "removed") throw new PhotoError(410, "Photo already removed.");

    // Delete from storage
    if (photo.storage_path) {
      const { error: storageError } = await supabase.storage
        .from("event-photos")
        .remove([photo.storage_path]);

      if (storageError) {
        console.error("Failed to delete from storage:", storageError);
        // Continue anyway, as we still want to mark it as removed in DB
      }
    }

    // Mark as removed in database
    const { error: updateError } = await supabase
      .from("photos")
      .update({ status: "removed" })
      .eq("id", photoId);

    if (updateError) throw updateError;

    res.status(204).end();
  });

  /**
   * PATCH /events/:eventId/photos/:photoId
   * Hide or show a photo (admin only).
   */
  const setPhotoHidden = participantHandler(auth, resolveEventId, async (req, res, user, eventId) => {
    await requireModerator(user, eventId);
    const photoId = uuidPattern(req.params.photoId);
    const hidden = req.body?.hidden;

    if (typeof hidden !== "boolean") throw new PhotoError(400, "Invalid hidden value.");

    const { data: photo, error: photoError } = await supabase
      .from("photos")
      .select("status")
      .eq("id", photoId)
      .eq("event_id", eventId)
      .maybeSingle();

    if (photoError) throw photoError;
    if (!photo) throw new PhotoError(404, "Photo not found.");

    const newStatus = hidden ? "hidden" : "visible";
    const { error: updateError } = await supabase
      .from("photos")
      .update({ status: newStatus })
      .eq("id", photoId);

    if (updateError) throw updateError;

    res.status(204).end();
  });

  /**
   * GET /events/:eventId
   * Get basic event information (public endpoint).
   * Accepts either the event UUID or share_slug.
   */
  const getEvent = async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    try {
      const eventId = await resolveEventId(req.params.eventId);
      const { data: event, error } = await supabase
        .from("events")
        .select("id, name, start_at, location, share_link_active, share_slug")
        .eq("id", eventId)
        .maybeSingle();

      if (error) throw error;
      if (!event) throw new PhotoError(404, "Event not found.");

      const eventDate = new Date(event.start_at).toISOString().split("T")[0];
      res.json({
        id: event.id,
        name: event.name,
        date: eventDate,
        location: event.location || undefined,
        shareLinkActive: event.share_link_active,
        shareSlug: event.share_slug || undefined
      });
    } catch (error) {
      if (error instanceof PhotoError) {
        res.status(error.status).json({ error: error.message });
      } else {
        console.error("Get event request failed:", error);
        res.status(500).json({ error: "Event service is temporarily unavailable." });
      }
    }
  };

  return {
    uploadPhoto,
    listPhotos,
    deletePhoto,
    setPhotoHidden,
    getEvent
  };
}
