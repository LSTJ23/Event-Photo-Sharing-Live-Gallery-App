import type { SupabaseClient } from "@supabase/supabase-js";
import type { Request, Response } from "express";
import { AuthError, type AuthService, type AuthUser } from "./authController.js";

class EventError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 500) {
    throw new EventError(400, `Invalid ${field}.`);
  }
  return value.trim();
}

function instant(value: unknown, field: string): string {
  const input = text(value, field);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input)) {
    throw new EventError(400, `Invalid ${field}.`);
  }
  const date = new Date(input);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== input) {
    throw new EventError(400, `Invalid ${field}.`);
  }
  return input;
}

function handler(
  auth: AuthService,
  role: "admin" | "organizer",
  fn: (req: Request, res: Response, user: AuthUser) => Promise<void>
) {
  return async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    try {
      const authorization = req.get("authorization");
      if (!authorization?.startsWith("Bearer ") || !authorization.slice(7).trim()) {
        throw new AuthError(401, "Please sign in.");
      }
      const user = await auth.currentUser(authorization.slice(7).trim());
      if (user.role !== role || user.mustChangePassword) {
        throw new AuthError(403, `${role === "admin" ? "Admin" : "Organizer"} access is required.`);
      }
      await fn(req, res, user);
    } catch (error) {
      if (error instanceof AuthError || error instanceof EventError) {
        res.status(error.status).json({ error: error.message });
      } else {
        console.error("Event request failed:", error);
        res.status(500).json({ error: "Event service is temporarily unavailable." });
      }
    }
  };
}

function emailString(value: unknown, field: string): string {
  const email = text(value, field).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new EventError(400, `Invalid ${field}.`);
  }
  return email;
}

function optionalText(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new EventError(400, `Invalid ${field}.`);
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > 500) throw new EventError(400, `Invalid ${field}.`);
  return trimmed;
}

const eventColumns = "id,organizer_id,name,location,hashtag,start_at,end_at,photo_capacity,share_slug,share_link_active,archived_at,created_at";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function eventId(value: unknown): string {
  if (typeof value !== "string" || !uuidPattern.test(value)) throw new EventError(404, "Event not found.");
  return value;
}

function parseEventInput(body: Record<string, unknown> | undefined, isCreating = true) {
  const name = text(body?.name, "event name");
  const location = text(body?.venue, "venue");
  const organizerId = text(body?.organizerId, "organizer");
  if (!uuidPattern.test(organizerId)) throw new EventError(400, "Invalid organizer.");
  const capacity = body?.capacity;
  if (typeof capacity !== "number" || !Number.isInteger(capacity) || capacity < 1 || capacity > 2147483647) {
    throw new EventError(400, "Photo capacity must be a positive whole number.");
  }
  const startAt = instant(body?.startAt, "start time");
  const endAt = instant(body?.endAt, "end time");
  if (endAt <= startAt) throw new EventError(400, "Event must end after it starts.");
  
  const now = Date.now();
  const startTime = Date.parse(startAt);
  if (isCreating && startTime < now) throw new EventError(400, "Event cannot start in the past.");
  
  const status = now < startTime ? "upcoming" : now <= Date.parse(endAt) ? "ongoing" : "ended";
  
  const hashtagValue = body?.hashtag;
  if (hashtagValue !== undefined && typeof hashtagValue !== "string") {
    throw new EventError(400, "Invalid hashtag.");
  }
  const hashtag = typeof hashtagValue === "string" ? hashtagValue.trim().replace(/^#/, "") : "";
  if (hashtag && (hashtag.length > 500 || !/^[A-Za-z0-9_]+$/.test(hashtag))) {
    throw new EventError(400, "Hashtag must contain only letters, numbers, and underscores.");
  }
  return {
    organizerId, status,
    fields: {
      organizer_id: organizerId, name, location, hashtag: hashtag || null,
      start_at: startAt, end_at: endAt, photo_capacity: capacity, status
    }
  };
}

export function createEventHandlers(supabase: SupabaseClient, auth: AuthService) {
  async function eventsWithStats(organizerId?: string) {
    let query = supabase.from("events").select(eventColumns).order("start_at", { ascending: false });
    if (organizerId) query = query.eq("organizer_id", organizerId);
    const events = await query;
    if (events.error) throw events.error;
    if (events.data.length === 0) return [];
    const stats = await supabase.from("event_stats").select("event_id,participant_count,photo_count")
      .in("event_id", events.data.map((row) => row.id));
    if (stats.error) throw stats.error;
    const counts = new Map(stats.data.map((row) => [row.event_id, row]));
    return events.data.map((row) => {
      const count = counts.get(row.id);
      if (!count) throw new Error("Missing event statistics.");
      return { ...row, participant_count: count.participant_count, photo_count: count.photo_count };
    });
  }

  async function requireActiveOrganizer(organizerId: string) {
    const organizer = await supabase.from("staff_users").select("id")
      .eq("id", organizerId).eq("role", "organizer").eq("is_active", true).maybeSingle();
    if (organizer.error) throw organizer.error;
    if (!organizer.data) throw new EventError(400, "Choose an active organizer.");
  }

  async function withStats<T extends { id: string }>(row: T) {
    const stats = await supabase.from("event_stats").select("participant_count,photo_count")
      .eq("event_id", row.id).maybeSingle();
    if (stats.error) throw stats.error;
    if (!stats.data) throw new Error("Missing event statistics.");
    return { ...row, participant_count: stats.data.participant_count, photo_count: stats.data.photo_count };
  }

  return {
    organizerEvents: handler(auth, "organizer", async (_req, res, user) => {
      res.json(await eventsWithStats(user.id));
    }),

    organizerSetArchived: handler(auth, "organizer", async (req, res, user) => {
      const slug = req.params.slug;
      if (typeof slug !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(slug)) throw new EventError(404, "Event not found.");
      if (typeof req.body?.archived !== "boolean") throw new EventError(400, "Invalid archived value.");
      const now = new Date().toISOString();
      let query = supabase.from("events").update({ archived_at: req.body.archived ? now : null })
        .eq("share_slug", slug).eq("organizer_id", user.id);
      if (req.body.archived) query = query.lt("end_at", now);
      const { data, error } = await query.select(eventColumns).maybeSingle();
      if (error) throw error;
      if (!data) throw new EventError(404, "Event not found, or it has not ended yet.");
      res.json(await withStats(data));
    }),

    organizers: handler(auth, "admin", async (_req, res) => {
      const { data, error } = await supabase.from("staff_users")
        .select("id,full_name,organization_name,email,must_change_password")
        .eq("role", "organizer").eq("is_active", true).order("full_name");
      if (error) throw error;
      res.json(data.map((row) => ({
        id: row.id, person: row.full_name, org: row.organization_name || row.full_name,
        email: row.email, status: row.must_change_password ? "invited" : "active"
      })));
    }),

    listEvents: handler(auth, "admin", async (_req, res) => {
      res.json(await eventsWithStats());
    }),

    createEvent: handler(auth, "admin", async (req, res) => {
      const input = parseEventInput(req.body);
      await requireActiveOrganizer(input.organizerId);
      const { data, error } = await supabase.from("events").insert(input.fields).select(eventColumns).single();
      if (error) throw error;
      res.status(201).json({ ...data, participant_count: 0, photo_count: 0 });
    }),

    updateEvent: handler(auth, "admin", async (req, res) => {
      const id = eventId(req.params.id);
      const input = parseEventInput(req.body, false);
      await requireActiveOrganizer(input.organizerId);
      const { data, error } = await supabase.from("events").update(input.fields)
        .eq("id", id).select(eventColumns).maybeSingle();
      if (error) {
        if (error.message.includes("Photo capacity cannot be lower")) {
          throw new EventError(409, "Photo capacity cannot be lower than the number of photos already shared.");
        }
        throw error;
      }
      if (!data) throw new EventError(404, "Event not found.");
      res.json(await withStats(data));
    }),

    setArchived: handler(auth, "admin", async (req, res) => {
      const id = eventId(req.params.id);
      if (typeof req.body?.archived !== "boolean") throw new EventError(400, "Invalid archived value.");
      const { data, error } = await supabase.from("events")
        .update({ archived_at: req.body.archived ? new Date().toISOString() : null })
        .eq("id", id).select(eventColumns).maybeSingle();
      if (error) throw error;
      if (!data) throw new EventError(404, "Event not found.");
      res.json(await withStats(data));
    }),

    organizerDeleteEvent: handler(auth, "organizer", async (req, res, user) => {
      const slug = req.params.slug;
      if (typeof slug !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(slug)) throw new EventError(404, "Event not found.");
      const { data, error } = await supabase.from("events").delete()
        .eq("share_slug", slug).eq("organizer_id", user.id).lt("end_at", new Date().toISOString()).select("id");
      if (error) throw error;
      if (data.length === 0) throw new EventError(404, "Event not found, or it has not ended yet.");
      res.status(204).end();
    }),

    deleteEvent: handler(auth, "admin", async (req, res) => {
      const { data, error } = await supabase.from("events").delete().eq("id", eventId(req.params.id)).select("id");
      if (error) throw error;
      if (data.length === 0) throw new EventError(404, "Event not found.");
      res.status(204).end();
    }),

    createOrganizer: handler(auth, "admin", async (req, res, user) => {
      const email = emailString(req.body?.email, "email");
      const fullName = text(req.body?.fullName, "full name");
      const organizationName = optionalText(req.body?.organizationName, "organization name");
      
      const result = await auth.createOrganizerAccount(email, fullName, organizationName, user.id);
      res.status(201).json(result);
    }),

    updateOrganizer: handler(auth, "admin", async (req, res) => {
      const id = req.params.id;
      if (typeof id !== "string" || !uuidPattern.test(id)) throw new EventError(404, "Organizer not found.");
      
      const fullName = text(req.body?.fullName, "full name");
      const organizationName = optionalText(req.body?.organizationName, "organization name");
      
      const { data, error } = await supabase.from("staff_users")
        .update({ full_name: fullName, organization_name: organizationName })
        .eq("id", id).eq("role", "organizer").select("id,full_name,organization_name,email,must_change_password")
        .maybeSingle();
      
      if (error) throw error;
      if (!data) throw new EventError(404, "Organizer not found.");
      
      res.json({
        id: data.id, person: data.full_name, org: data.organization_name || data.full_name,
        email: data.email, status: data.must_change_password ? "invited" : "active"
      });
    }),

    deleteOrganizer: handler(auth, "admin", async (req, res, user) => {
      const id = req.params.id;
      if (typeof id !== "string" || !uuidPattern.test(id)) throw new EventError(404, "Organizer not found.");
      
      const { data: staffData, error: staffError } = await supabase.from("staff_users")
        .select("id").eq("id", id).eq("role", "organizer").maybeSingle();
      
      if (staffError) throw staffError;
      if (!staffData) throw new EventError(404, "Organizer not found.");
      
      const { error: updateError } = await supabase.from("staff_users")
        .update({ is_active: false }).eq("id", id);
      
      if (updateError) throw updateError;
      
      try {
        await supabase.from("audit_logs").insert({
          staff_id: user.id,
          action: "DELETE_ORGANIZER",
          entity_type: "organizer",
          entity_id: id,
          metadata: {}
        });
      } catch (auditError) {
        console.error("Failed to log audit event for organizer deletion:", auditError);
      }
      
      res.status(204).end();
    })
  };
}
