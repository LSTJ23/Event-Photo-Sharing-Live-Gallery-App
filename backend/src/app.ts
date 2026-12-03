import express from "express";
import cors from "cors";
import multer from "multer";
import { createAuthHandlers, type AuthService } from "./controllers/authController.js";
import { createEventHandlers } from "./controllers/eventController.js";
import { createReportHandlers } from "./controllers/reportController.js";
import { createPhotoHandlers } from "./controllers/photoController.js";
import { checkSupabaseDatabase } from "./supabase.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminAnalyticsHandlers } from "./controllers/adminAnalyticsController.js";
import { createAnalyticsHandlers } from "./controllers/analyticsController.js";

export interface Database {
  query(sql: string): Promise<unknown>;
}

export interface AppServices {
  auth?: AuthService;
  supabase?: SupabaseClient;
}

export function createApp(
  database: Database,
  checkSupabase: () => Promise<void> = checkSupabaseDatabase,
  services: AppServices = {}
) {
  const app = express();

  // Enable CORS for all routes
  app.use(cors());

  app.use(express.json());

  // Configure multer for file uploads (max 50MB)
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype.startsWith("image/")) {
        cb(null, true);
      } else {
        cb(new Error("Only image files are allowed"));
      }
    }
  });

  app.get("/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/health/db", async (_request, response) => {
    await database.query("SELECT 1");
    response.status(200).json({ status: "ok", database: "connected" });
  });

  app.get("/health/supabase", async (_request, response) => {
    try {
      await checkSupabase();
      response.status(200).json({ status: "ok", database: "connected" });
    } catch (error) {
      console.error("Supabase database health check failed:", error);
      response.status(503).json({ status: "error", database: "unavailable" });
    }
  });

  if (services.auth) {
    const auth = createAuthHandlers(services.auth);
    app.post("/api/auth/join", auth.joinEvent);
    app.post("/api/auth/login", auth.login);
    app.get("/api/auth/me", auth.me);
    app.post("/api/auth/password", auth.changePassword);
    app.get("/api/auth/events/:eventId", auth.event);
  }

  if (services.supabase && services.auth) {
    const events = createEventHandlers(services.supabase, services.auth);
    const adminAnalytics = createAdminAnalyticsHandlers(services.supabase, services.auth);
    app.get("/api/admin/analytics", adminAnalytics.adminAnalytics);
    const analytics = createAnalyticsHandlers(services.supabase, services.auth);
    app.get("/api/organizer/events/:slug/analytics", analytics.organizerEventAnalytics);
    app.post("/api/admin/events", events.createEvent);
    app.put("/api/admin/events/:id", events.updateEvent);
    app.patch("/api/admin/events/:id/archive", events.setArchived);
    app.delete("/api/admin/events/:id", events.deleteEvent);
    app.get("/api/admin/events", events.listEvents);
    app.post("/api/admin/organizers", events.createOrganizer);
    app.get("/api/admin/organizers", events.organizers);
    app.patch("/api/admin/organizers/:id", events.updateOrganizer);
    app.delete("/api/admin/organizers/:id", events.deleteOrganizer);
    app.get("/api/organizer/events", events.organizerEvents);
    app.patch("/api/organizer/events/:slug/archive", events.organizerSetArchived);
    app.delete("/api/organizer/events/:slug", events.organizerDeleteEvent);

    const reports = createReportHandlers(services.supabase, services.auth);
    app.post("/api/events/:slug/photos/:photoId/reports", reports.submit);
    app.get("/api/organizer/reports", reports.organizerList);
    app.patch("/api/organizer/reports/:id", reports.organizerReview);
    app.get("/api/admin/reports", reports.adminList);
    app.patch("/api/admin/reports/:id", reports.adminReview);
    // Photo endpoints
    const photos = createPhotoHandlers(services.supabase, services.auth);
    app.get("/events/:eventId", photos.getEvent);
    app.get("/events/:eventId/photos", photos.listPhotos);
    app.post("/events/:eventId/photos", upload.single("photo"), photos.uploadPhoto);
    app.delete("/events/:eventId/photos/:photoId", photos.deletePhoto);
    app.patch("/events/:eventId/photos/:photoId", photos.setPhotoHidden);
  }

  app.use((error: unknown, _request: express.Request, response: express.Response, next: express.NextFunction) => {
    if (response.headersSent) return next(error);
    const status = typeof error === "object" && error !== null && "status" in error && error.status === 400 ? 400 : 500;
    response.status(status).json({ error: status === 400 ? "Invalid request body." : "Something went wrong. Please try again." });
  });

  return app;
}