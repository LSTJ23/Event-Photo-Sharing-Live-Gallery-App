import { createClient } from "@supabase/supabase-js";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { AuthService } from "./authController.js";

const admin = {
  id: "admin-1",
  name: "Test Admin",
  email: "admin@example.test",
  role: "admin" as const,
  mustChangePassword: false
};

const auth: AuthService = {
  signIn: vi.fn(),
  joinEvent: vi.fn(),
  currentUser: vi.fn(),
  changePassword: vi.fn(),
  event: vi.fn(),
  createOrganizerAccount: vi.fn()
};

// Deliberately not in date order, to prove the API sorts them.
const eventRows = [
  { id: "id-3", name: "Freshmen Welcome Night", organizer_id: "org-1", start_at: "2026-08-22T08:00:00.000Z", end_at: "2026-08-22T14:00:00.000Z", photo_capacity: 300, share_slug: "freshmen-welcome-night", archived_at: null },
  { id: "id-2", name: "Event 2", organizer_id: "org-2", start_at: "2026-12-03T02:00:00.000Z", end_at: "2026-12-03T08:00:00.000Z", photo_capacity: 300, share_slug: "event-2", archived_at: null },
  { id: "id-1", name: "DLSU CSO Event", organizer_id: "org-1", start_at: "2026-10-14T10:00:00.000Z", end_at: "2026-12-31T16:00:00.000Z", photo_capacity: 200, share_slug: "dlsu-cso-event", archived_at: null }
];
const statRows = [
  { event_id: "id-1", participant_count: 22, photo_count: 48 },
  { event_id: "id-2", participant_count: 0, photo_count: 0 },
  { event_id: "id-3", participant_count: 31, photo_count: 126 }
];
const staffRows = [
  { id: "org-1", full_name: "Person 1", organization_name: "Org 1" },
  { id: "org-2", full_name: "Org 2", organization_name: null }
];

const fetchMock = vi.fn<typeof fetch>();
const client = createClient("http://127.0.0.1:12345", "test-key", {
  global: { fetch: fetchMock },
  auth: { persistSession: false }
});
const app = createApp({ query: vi.fn() }, undefined, { auth, supabase: client });

const token = { Authorization: "Bearer token" };
const url = "/api/admin/analytics";
const paths = () => fetchMock.mock.calls.map(([target]) => new URL(String(target)).pathname);

function mockDatabase(events: unknown[] = eventRows) {
  fetchMock.mockImplementation(async (target) => {
    const path = new URL(String(target)).pathname;
    if (path.endsWith("/events")) return Response.json(events);
    if (path.endsWith("/event_stats")) return Response.json(statRows);
    if (path.endsWith("/staff_users")) return Response.json(staffRows);
    throw new Error(`Unexpected request: ${path}`);
  });
}

// Only the clock is faked, so supertest keeps working.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T12:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth.currentUser).mockResolvedValue(admin);
  mockDatabase();
});

describe("GET /api/admin/analytics", () => {
  it("returns whole-app analytics", async () => {
    const response = await request(app).get(url).set(token);

    expect(response.status).toBe(200);
    expect(response.body.filter).toBe("all");
    expect(response.body.counts).toEqual({ all: 3, live: 1, upcoming: 1, past: 1, archived: 0 });
    expect(response.body.totals).toEqual({ events: 3, participants: 53, photos: 174, photosPerEvent: 58 });
    expect(response.body.topByParticipants.map((e: { name: string }) => e.name)).toEqual([
      "Freshmen Welcome Night",
      "DLSU CSO Event"
    ]);
    expect(response.body.topByPhotos.map((e: { photos: number }) => e.photos)).toEqual([126, 48]);
  });

  it("lists events newest first with organizer names, status and photo limit", async () => {
    const response = await request(app).get(url).set(token);

    expect(response.body.events.map((e: { name: string }) => e.name)).toEqual([
      "Event 2",
      "DLSU CSO Event",
      "Freshmen Welcome Night"
    ]);
    expect(response.body.events[0]).toMatchObject({
      name: "Event 2",
      status: "upcoming",
      organizer: { id: "org-2", name: "Org 2" },
      participants: 0,
      photos: 0,
      photoCapacity: 300
    });
    expect(response.body.events[1]).toMatchObject({ status: "live", organizer: { name: "Org 1" }, photos: 48, photoCapacity: 200 });
    expect(response.body.events[2].status).toBe("past");
  });

  it("filters the totals by tab", async () => {
    const response = await request(app).get(`${url}?status=past`).set(token);

    expect(response.status).toBe(200);
    expect(response.body.filter).toBe("past");
    expect(response.body.totals).toEqual({ events: 1, participants: 31, photos: 126, photosPerEvent: 126 });
    expect(response.body.counts.all).toBe(3);
  });

  it("rejects an unknown status filter without touching the database", async () => {
    expect((await request(app).get(`${url}?status=bogus`).set(token)).status).toBe(400);
    expect((await request(app).get(`${url}?status=live&status=past`).set(token)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns clean zeros and skips the other queries when there are no events", async () => {
    mockDatabase([]);

    const response = await request(app).get(url).set(token);

    expect(response.status).toBe(200);
    expect(response.body.totals).toEqual({ events: 0, participants: 0, photos: 0, photosPerEvent: 0 });
    expect(response.body.events).toEqual([]);
    expect(paths().some((path) => path.endsWith("/event_stats"))).toBe(false);
  });

  it("returns 401 without a session", async () => {
    expect((await request(app).get(url)).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 403 for organizers and for admins who must change their password", async () => {
    vi.mocked(auth.currentUser).mockResolvedValueOnce({ ...admin, role: "organizer" });
    expect((await request(app).get(url).set(token)).status).toBe(403);

    vi.mocked(auth.currentUser).mockResolvedValueOnce({ ...admin, mustChangePassword: true });
    expect((await request(app).get(url).set(token)).status).toBe(403);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a generic 500 when the database fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // An error response fails right away. A rejected fetch would make supabase-js retry for several seconds.
    fetchMock.mockResolvedValue(Response.json({ message: "database down secret" }, { status: 400 }));

    const response = await request(app).get(url).set(token);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: "Analytics are temporarily unavailable." });
    expect(JSON.stringify(response.body)).not.toContain("secret");
    log.mockRestore();
  });
});