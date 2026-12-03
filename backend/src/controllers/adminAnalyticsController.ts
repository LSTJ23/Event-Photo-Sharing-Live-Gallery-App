import type { SupabaseClient } from "@supabase/supabase-js";
import type { Request, Response } from "express";
import { buildAdminAnalytics, STATUS_FILTERS, type EventRecord, type StatusFilter } from "../adminAnalytics.js";
import { AuthError, type AuthService } from "./authController.js";

class AnalyticsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function statusFilter(value: unknown): StatusFilter {
  if (value === undefined) return "all";
  if (typeof value === "string" && (STATUS_FILTERS as readonly string[]).includes(value)) {
    return value as StatusFilter;
  }
  throw new AnalyticsError(400, "Invalid status filter.");
}

export function createAdminAnalyticsHandlers(supabase: SupabaseClient, auth: AuthService) {
  return {
    // GET /api/admin/analytics?status=all|live|upcoming|past|archived
    adminAnalytics: async (req: Request, res: Response) => {
      res.set("Cache-Control", "no-store");
      try {
        const authorization = req.get("authorization");
        if (!authorization?.startsWith("Bearer ") || !authorization.slice(7).trim()) {
          throw new AuthError(401, "Please sign in.");
        }
        const user = await auth.currentUser(authorization.slice(7).trim());
        if (user.role !== "admin" || user.mustChangePassword) {
          throw new AuthError(403, "Admin access is required.");
        }

        const filter = statusFilter(req.query.status);

        const events = await supabase.from("events")
          .select("id,name,organizer_id,start_at,end_at,photo_capacity,share_slug,archived_at")
          .order("start_at", { ascending: false });
        if (events.error) throw events.error;

        let records: EventRecord[] = [];
        if (events.data.length > 0) {
          const organizerIds = [...new Set(events.data.map((row) => row.organizer_id as string))];
          const [stats, organizers] = await Promise.all([
            supabase.from("event_stats").select("event_id,participant_count,photo_count")
              .in("event_id", events.data.map((row) => row.id)),
            supabase.from("staff_users").select("id,full_name,organization_name").in("id", organizerIds)
          ]);
          if (stats.error) throw stats.error;
          if (organizers.error) throw organizers.error;

          const counts = new Map(stats.data.map((row) => [row.event_id, row]));
          const names = new Map(organizers.data.map((row) => [row.id, row.organization_name?.trim() || row.full_name]));

          records = events.data.map((row) => {
            const count = counts.get(row.id);
            if (!count) throw new Error("Missing event statistics.");
            return {
              id: row.id,
              name: row.name,
              slug: row.share_slug,
              startAt: row.start_at,
              endAt: row.end_at,
              archivedAt: row.archived_at,
              photoCapacity: row.photo_capacity,
              organizer: { id: row.organizer_id, name: names.get(row.organizer_id) ?? "Unknown organizer" },
              participants: Number(count.participant_count),
              photos: Number(count.photo_count)
            };
          });
        }

        res.json(buildAdminAnalytics(records, filter));
      } catch (error) {
        if (error instanceof AuthError || error instanceof AnalyticsError) {
          res.status(error.status).json({ error: error.message });
        } else {
          console.error("Admin analytics request failed:", error);
          res.status(500).json({ error: "Analytics are temporarily unavailable." });
        }
      }
    }
  };
}