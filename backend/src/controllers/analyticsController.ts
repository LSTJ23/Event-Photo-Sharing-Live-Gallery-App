import type { SupabaseClient } from "@supabase/supabase-js";
import type { Request, Response } from "express";
import { buildAnalytics, type HourlyRow } from "../analytics.js";
import { AuthError, type AuthService } from "./authController.js";

class AnalyticsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function createAnalyticsHandlers(supabase: SupabaseClient, auth: AuthService) {
  return {
    // GET /api/organizer/events/:slug/analytics
    organizerEventAnalytics: async (req: Request, res: Response) => {
      res.set("Cache-Control", "no-store");
      try {
        const authorization = req.get("authorization");
        if (!authorization?.startsWith("Bearer ") || !authorization.slice(7).trim()) {
          throw new AuthError(401, "Please sign in.");
        }
        const user = await auth.currentUser(authorization.slice(7).trim());
        if (user.role !== "organizer" || user.mustChangePassword) {
          throw new AuthError(403, "Organizer access is required.");
        }

        const slug = req.params.slug;
        if (typeof slug !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(slug)) {
          throw new AnalyticsError(404, "Event not found.");
        }

        // Only this organizer's own event, so other organizers' events look like they don't exist.
        const event = await supabase.from("events")
          .select("id,name,start_at,end_at,photo_capacity,share_slug")
          .eq("share_slug", slug).eq("organizer_id", user.id).maybeSingle();
        if (event.error) throw event.error;
        if (!event.data) throw new AnalyticsError(404, "Event not found.");

        const [stats, hourly] = await Promise.all([
          supabase.from("event_stats").select("participant_count,photo_count")
            .eq("event_id", event.data.id).maybeSingle(),
          supabase.rpc("event_hourly_photo_counts", { p_event_id: event.data.id })
        ]);
        if (stats.error) throw stats.error;
        if (hourly.error) throw hourly.error;
        if (!stats.data) throw new Error("Missing event statistics.");

        res.json(buildAnalytics({
          event: {
            id: event.data.id,
            name: event.data.name,
            slug: event.data.share_slug,
            startAt: event.data.start_at,
            endAt: event.data.end_at,
            photoCapacity: event.data.photo_capacity
          },
          photoCount: Number(stats.data.photo_count),
          participantCount: Number(stats.data.participant_count),
          hourly: (hourly.data ?? []) as HourlyRow[]
        }));
      } catch (error) {
        if (error instanceof AuthError || error instanceof AnalyticsError) {
          res.status(error.status).json({ error: error.message });
        } else {
          console.error("Analytics request failed:", error);
          res.status(500).json({ error: "Analytics are temporarily unavailable." });
        }
      }
    }
  };
}