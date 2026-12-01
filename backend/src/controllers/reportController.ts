import type { SupabaseClient } from "@supabase/supabase-js";
import type { Request, Response } from "express";
import { AuthError, type AuthService, type AuthUser } from "./authController.js";

// Access checks happen in the SQL functions (20261201120100_photo_report_functions.sql).
// Photo deletion isn't here, the dashboards reuse the gallery's removePhotos().

class ReportError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const REPORT_REASONS = ["inappropriate", "offensive", "spam", "privacy", "not_from_event", "other"] as const;
const REVIEW_STATUSES = ["pending", "dismissed", "resolved"] as const;
const DESCRIPTION_MAX = 200;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const slugPattern = /^[A-Za-z0-9_-]{1,64}$/;

const databaseErrors: Record<string, [number, string]> = {
  REPORT_EVENT_NOT_FOUND: [404, "Event not found."],
  REPORT_NOT_PARTICIPANT: [403, "Join this event first."],
  REPORT_PHOTO_NOT_FOUND: [404, "Photo not found."],
  REPORT_ALREADY_SENT: [409, "You already reported this photo."],
  REPORT_STAFF_REQUIRED: [403, "Staff access is required."],
  REPORT_NOT_FOUND: [404, "Report not found."]
};

function databaseError(error: { message?: string }): Error {
  const known = error.message ? databaseErrors[error.message] : undefined;
  return known ? new ReportError(known[0], known[1]) : (error as Error);
}

function bearer(req: Request): string {
  const authorization = req.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) throw new AuthError(401, "Please sign in.");
  return token;
}

function respond(fn: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof AuthError || error instanceof ReportError) {
        res.status(error.status).json({ error: error.message });
      } else {
        console.error("Report request failed:", error);
        res.status(500).json({ error: "Report service is temporarily unavailable." });
      }
    }
  };
}

function staffHandler(
  auth: AuthService,
  role: "admin" | "organizer",
  fn: (req: Request, res: Response, user: AuthUser) => Promise<void>
) {
  return respond(async (req, res) => {
    const user = await auth.currentUser(bearer(req));
    if (user.role !== role || user.mustChangePassword) {
      throw new AuthError(403, `${role === "admin" ? "Admin" : "Organizer"} access is required.`);
    }
    await fn(req, res, user);
  });
}

function parseReport(body: Record<string, unknown> | undefined) {
  const reason = body?.reason;
  if (typeof reason !== "string" || !(REPORT_REASONS as readonly string[]).includes(reason)) {
    throw new ReportError(400, "Choose a reason.");
  }
  const raw = body?.description;
  if (raw !== undefined && raw !== null && typeof raw !== "string") throw new ReportError(400, "Invalid description.");
  const description = typeof raw === "string" ? raw.trim() : "";
  if (description.length > DESCRIPTION_MAX) {
    throw new ReportError(400, `Keep the description under ${DESCRIPTION_MAX} characters.`);
  }
  if (reason === "other" && !description) throw new ReportError(400, "Describe what's wrong with the photo.");
  return { reason, description: description || null };
}

function reportId(value: unknown): string {
  if (typeof value !== "string" || !uuidPattern.test(value)) throw new ReportError(404, "Report not found.");
  return value;
}

export function createReportHandlers(supabase: SupabaseClient, auth: AuthService) {
  async function list(staffId: string) {
    const { data, error } = await supabase.rpc("list_photo_reports", { p_staff_id: staffId });
    if (error) throw databaseError(error);
    return data;
  }

  async function review(req: Request, staffId: string) {
    const id = reportId(req.params.id);
    const status = req.body?.status;
    if (typeof status !== "string" || !(REVIEW_STATUSES as readonly string[]).includes(status)) {
      throw new ReportError(400, "Invalid report status.");
    }
    const { data, error } = await supabase
      .rpc("review_photo_report", { p_report_id: id, p_staff_id: staffId, p_status: status })
      .single();
    if (error) throw databaseError(error);
    return data;
  }

  return {
    submit: respond(async (req, res) => {
      const slug = req.params.slug;
      const photoId = req.params.photoId;
      if (typeof slug !== "string" || !slugPattern.test(slug)) throw new ReportError(404, "Event not found.");
      if (typeof photoId !== "string" || !uuidPattern.test(photoId)) throw new ReportError(404, "Photo not found.");
      const user = await auth.currentUser(bearer(req), slug);
      if (user.role !== "participant") throw new AuthError(403, "Only event participants can report photos.");
      const input = parseReport(req.body);
      const { data, error } = await supabase.rpc("submit_photo_report", {
        p_share_slug: slug,
        p_photo_id: photoId,
        p_auth_user_id: user.id,
        p_reason: input.reason,
        p_description: input.description
      });
      if (error) throw databaseError(error);
      res.status(201).json({ id: data });
    }),

    organizerList: staffHandler(auth, "organizer", async (_req, res, user) => {
      res.json(await list(user.id));
    }),
    adminList: staffHandler(auth, "admin", async (_req, res, user) => {
      res.json(await list(user.id));
    }),
    organizerReview: staffHandler(auth, "organizer", async (req, res, user) => {
      res.json(await review(req, user.id));
    }),
    adminReview: staffHandler(auth, "admin", async (req, res, user) => {
      res.json(await review(req, user.id));
    })
  };
}
