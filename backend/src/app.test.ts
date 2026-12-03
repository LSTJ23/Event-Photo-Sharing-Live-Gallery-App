import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp, type Database } from "./app.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthService } from "./controllers/authController.js";

describe("health endpoints", () => {
  const query = vi.fn<Database["query"]>().mockResolvedValue({ rows: [{ "?column?": 1 }] });
  const app = createApp({ query });

  it("reports that the API is healthy", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("checks the database connection", async () => {
    const response = await request(app).get("/health/db");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", database: "connected" });
    expect(query).toHaveBeenCalledWith("SELECT 1");
  });
});

describe("event endpoints", () => {
  it("GET /events/:eventId returns event details", async () => {
    const mockSupabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: "event-123",
                name: "Test Event",
                start_at: "2025-12-15T18:00:00.000Z",
                location: "Manila",
                share_link_active: true
              },
              error: null
            })
          })
        })
      })
    } as unknown as SupabaseClient;

    const mockAuth = {} as AuthService;
    const query = vi.fn<Database["query"]>();
    const app = createApp({ query }, undefined, {
      supabase: mockSupabase,
      auth: mockAuth
    });

    const response = await request(app).get("/events/event-123");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: "event-123",
      name: "Test Event",
      date: "2025-12-15",
      location: "Manila",
      shareLinkActive: true
    });
  });

  it("GET /events/:eventId returns 404 for non-existent event", async () => {
    const mockSupabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: null,
              error: null
            })
          })
        })
      })
    } as unknown as SupabaseClient;

    const mockAuth = {} as AuthService;
    const query = vi.fn<Database["query"]>();
    const app = createApp({ query }, undefined, {
      supabase: mockSupabase,
      auth: mockAuth
    });

    const response = await request(app).get("/events/nonexistent");

    expect(response.status).toBe(404);
    expect(response.body).toHaveProperty("error");
  });
});
