import { createClient } from "@supabase/supabase-js";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { AuthError, type AuthService } from "./authController.js";

const organizerId = "11111111-1111-4111-8111-111111111111";
const eventId = "22222222-2222-4222-8222-222222222222";
const admin = { id: "admin", name: "Admin", email: "admin@example.test", role: "admin" as const, mustChangePassword: false };
const auth: AuthService = {
  signIn: vi.fn(),
  joinEvent: vi.fn(),
  currentUser: vi.fn(),
  changePassword: vi.fn(),
  event: vi.fn(),
  createOrganizerAccount: vi.fn()
};
const input = {
  name: " Event ", venue: " Venue ", organizerId, hashtag: "#MyEvent",
  capacity: 100, startAt: "2027-01-01T10:00:00.000Z", endAt: "2027-01-01T11:00:00.000Z"
};
const saved = {
  id: eventId, organizer_id: organizerId, name: "Event", location: "Venue", hashtag: "MyEvent",
  start_at: input.startAt, end_at: input.endAt, photo_capacity: 100, share_slug: "public-link",
  share_link_active: true, archived_at: null, created_at: "2026-01-01T00:00:00.000Z"
};

const fetchMock = vi.fn<typeof fetch>();
const client = createClient("http://127.0.0.1:12345", "test-key", {
  global: { fetch: fetchMock }, auth: { persistSession: false }
});
const app = createApp({ query: vi.fn() }, undefined, { auth, supabase: client });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth.currentUser).mockResolvedValue(admin);
  fetchMock.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/staff_users")) return Response.json({ id: organizerId });
    if (path.endsWith("/events") && init?.method === "POST") return Response.json(saved, { status: 201 });
    if (path.endsWith("/events")) return Response.json([saved]);
    if (path.endsWith("/event_stats")) return Response.json([{ event_id: eventId, participant_count: 2, photo_count: 3 }]);
    throw new Error(`Unexpected request: ${path}`);
  });
});

describe("admin event management", () => {
  const token = { Authorization: "Bearer token" };
  const calls = () => fetchMock.mock.calls.map(([url, init]) => ({ url: new URL(String(url)), init }));

  beforeEach(() => {
    fetchMock.mockImplementation(async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/staff_users")) return Response.json({ id: organizerId });
      if (path.endsWith("/event_stats")) return Response.json({ participant_count: 2, photo_count: 3 });
      if (path.endsWith("/events") && init?.method === "PATCH") return Response.json({ ...saved, name: "Renamed" });
      if (path.endsWith("/events") && init?.method === "DELETE") return Response.json([{ id: eventId }]);
      throw new Error(`Unexpected request: ${init?.method} ${path}`);
    });
  });

  it("updates an event with the same validation, keeping the id and share link", async () => {
    const response = await request(app).put(`/api/admin/events/${eventId}`).set(token).send({ ...input, name: "Renamed" });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: eventId, name: "Renamed", share_slug: "public-link", photo_count: 3 });
    const patch = calls().find((c) => c.init?.method === "PATCH");
    expect(patch?.url.searchParams.get("id")).toBe(`eq.${eventId}`);
    const body = JSON.parse(String(patch?.init?.body));
    expect(body).toMatchObject({ name: "Renamed", photo_capacity: 100 });
    expect(body).not.toHaveProperty("share_slug");
    expect(body).not.toHaveProperty("id");
  });

  it("rejects bad update input, bad ids and non-admins before touching the database", async () => {
    expect((await request(app).put(`/api/admin/events/${eventId}`).set(token).send({ ...input, capacity: 0 })).status).toBe(400);
    expect((await request(app).put("/api/admin/events/not-a-uuid").set(token).send(input)).status).toBe(404);
    expect((await request(app).put(`/api/admin/events/${eventId}`).send(input)).status).toBe(401);
    vi.mocked(auth.currentUser).mockResolvedValue({ ...admin, role: "organizer" });
    expect((await request(app).put(`/api/admin/events/${eventId}`).set(token).send(input)).status).toBe(403);
    expect((await request(app).delete(`/api/admin/events/${eventId}`).set(token)).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 404 when updating an event that does not exist", async () => {
    fetchMock.mockImplementation(async (url) => new URL(String(url)).pathname.endsWith("/staff_users")
      ? Response.json({ id: organizerId }) : Response.json(null));
    expect((await request(app).put(`/api/admin/events/${eventId}`).set(token).send(input)).status).toBe(404);
  });

  it("returns a readable 409 when capacity is lowered below the shared photo count", async () => {
    fetchMock.mockImplementation(async (url) => new URL(String(url)).pathname.endsWith("/staff_users")
      ? Response.json({ id: organizerId })
      : Response.json({ message: "Photo capacity cannot be lower than the current photo count" }, { status: 400 }));
    const response = await request(app).put(`/api/admin/events/${eventId}`).set(token).send({ ...input, capacity: 1 });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/cannot be lower/);
  });

  it("archives and restores an event", async () => {
    const response = await request(app).patch(`/api/admin/events/${eventId}/archive`).set(token).send({ archived: true });
    expect(response.status).toBe(200);
    expect(JSON.parse(String(calls().find((c) => c.init?.method === "PATCH")?.init?.body)).archived_at).toEqual(expect.any(String));
    fetchMock.mockClear();
    await request(app).patch(`/api/admin/events/${eventId}/archive`).set(token).send({ archived: false });
    expect(JSON.parse(String(calls().find((c) => c.init?.method === "PATCH")?.init?.body))).toEqual({ archived_at: null });
    expect((await request(app).patch(`/api/admin/events/${eventId}/archive`).set(token).send({ archived: "yes" })).status).toBe(400);
  });

  it("deletes an event by id and 404s when nothing was deleted", async () => {
    const response = await request(app).delete(`/api/admin/events/${eventId}`).set(token);
    expect(response.status).toBe(204);
    expect(calls().find((c) => c.init?.method === "DELETE")?.url.searchParams.get("id")).toBe(`eq.${eventId}`);
    fetchMock.mockResolvedValue(Response.json([]));
    expect((await request(app).delete(`/api/admin/events/${eventId}`).set(token)).status).toBe(404);
    expect((await request(app).delete("/api/admin/events/not-a-uuid").set(token)).status).toBe(404);
  });

  it("returns a generic error when the database fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockResolvedValue(Response.json({ message: "connection refused to db.internal" }, { status: 500 }));
    const response = await request(app).delete(`/api/admin/events/${eventId}`).set(token);
    expect(response.status).toBe(500);
    expect(JSON.stringify(response.body)).not.toContain("db.internal");
    log.mockRestore();
  });
});

describe("organizer events", () => {
  const organizer = { ...admin, id: organizerId, role: "organizer" as const };

  it("returns only the signed-in organizer's events", async () => {
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    const response = await request(app).get("/api/organizer/events").set("Authorization", "Bearer token");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject([{ id: eventId, share_slug: "public-link", participant_count: 2, photo_count: 3 }]);
    const events = fetchMock.mock.calls.map(([url]) => new URL(String(url))).find((url) => url.pathname.endsWith("/events"));
    expect(events?.searchParams.get("organizer_id")).toBe(`eq.${organizerId}`);
  });

  it("returns an empty list without querying statistics", async () => {
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    fetchMock.mockResolvedValue(Response.json([]));
    const response = await request(app).get("/api/organizer/events").set("Authorization", "Bearer token");
    expect(response.body).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lets an organizer archive and restore only their own ended events", async () => {
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    fetchMock.mockImplementation(async (url) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/event_stats")) return Response.json({ participant_count: 0, photo_count: 0 });
      return Response.json({ ...saved, archived_at: "2027-02-01T00:00:00.000Z" });
    });
    const response = await request(app).patch("/api/organizer/events/public-link/archive")
      .set("Authorization", "Bearer token").send({ archived: true });
    expect(response.status).toBe(200);
    const patch = fetchMock.mock.calls.map(([url, init]) => ({ url: new URL(String(url)), init })).find((c) => c.init?.method === "PATCH");
    expect(patch?.url.searchParams.get("share_slug")).toBe("eq.public-link");
    expect(patch?.url.searchParams.get("organizer_id")).toBe(`eq.${organizerId}`);
    expect(patch?.url.searchParams.get("end_at")).toMatch(/^lt\./);
    fetchMock.mockClear();
    await request(app).patch("/api/organizer/events/public-link/archive").set("Authorization", "Bearer token").send({ archived: false });
    const restore = new URL(String(fetchMock.mock.calls[0][0]));
    expect(restore.searchParams.has("end_at")).toBe(false);
  });

  it("lets an organizer delete only their own ended events", async () => {
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    fetchMock.mockResolvedValue(Response.json([{ id: eventId }]));
    const del = () => request(app).delete("/api/organizer/events/public-link").set("Authorization", "Bearer token");
    expect((await del()).status).toBe(204);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.get("share_slug")).toBe("eq.public-link");
    expect(url.searchParams.get("organizer_id")).toBe(`eq.${organizerId}`);
    expect(url.searchParams.get("end_at")).toMatch(/^lt\./);
    fetchMock.mockResolvedValue(Response.json([]));
    expect((await del()).status).toBe(404);
    vi.mocked(auth.currentUser).mockResolvedValue(admin);
    expect((await del()).status).toBe(403);
  });

  it("returns 404 for someone else's or unfinished event, and blocks admins and bad input", async () => {
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    fetchMock.mockResolvedValue(Response.json(null));
    const patch = () => request(app).patch("/api/organizer/events/public-link/archive").set("Authorization", "Bearer token");
    expect((await patch().send({ archived: true })).status).toBe(404);
    expect((await patch().send({ archived: "yes" })).status).toBe(400);
    vi.mocked(auth.currentUser).mockResolvedValue(admin);
    fetchMock.mockClear();
    expect((await patch().send({ archived: true })).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects missing sessions and non-organizers, and keeps admin routes admin-only", async () => {
    expect((await request(app).get("/api/organizer/events")).status).toBe(401);
    expect((await request(app).get("/api/organizer/events").set("Authorization", "Bearer token")).status).toBe(403);
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    expect((await request(app).get("/api/admin/events").set("Authorization", "Bearer token")).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("admin event creation", () => {
  it("requires a verified admin session", async () => {
    expect((await request(app).post("/api/admin/events").send(input)).status).toBe(401);
    vi.mocked(auth.currentUser).mockResolvedValue({ ...admin, role: "organizer" });
    expect((await request(app).post("/api/admin/events").set("Authorization", "Bearer token").send(input)).status).toBe(403);
    vi.mocked(auth.currentUser).mockResolvedValue({ ...admin, mustChangePassword: true });
    expect((await request(app).post("/api/admin/events").set("Authorization", "Bearer token").send(input)).status).toBe(403);
    vi.mocked(auth.currentUser).mockRejectedValue(new AuthError(401, "Session expired."));
    expect((await request(app).post("/api/admin/events").set("Authorization", "Bearer bad").send(input)).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a JSON error for a malformed request body", async () => {
    const response = await request(app).post("/api/admin/events")
      .set("Authorization", "Bearer t").set("Content-Type", "application/json").send("{bad");
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "Invalid request body." });
  });

  it("does not expose the old unauthenticated event routes", async () => {
    expect((await request(app).post("/api/events").send(input)).status).toBe(404);
    expect((await request(app).delete(`/api/events/${eventId}`)).status).toBe(404);
  });

  it("inserts validated fields and lets the database generate the UUID and share link", async () => {
    const response = await request(app).post("/api/admin/events").set("Authorization", "Bearer token").send(input);
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ id: eventId, share_slug: "public-link", name: "Event", photo_count: 0 });
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(post).toBeDefined();
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
      organizer_id: organizerId, name: "Event", location: "Venue", hashtag: "MyEvent",
      start_at: input.startAt, end_at: input.endAt, photo_capacity: 100
    });
    expect(JSON.parse(String(post?.[1]?.body))).not.toHaveProperty("id");
    expect(JSON.parse(String(post?.[1]?.body))).not.toHaveProperty("share_slug");
  });

  it.each([
    { name: "" }, { organizerId: "not-a-uuid" }, { capacity: 0 }, { capacity: true },
    { capacity: -15 }, { capacity: "a" }, { capacity: 1.5 }, { capacity: null }, { venue: "" }, { startAt: "" },
    { startAt: "tomorrow" }, { startAt: undefined }, { organizerId: "" },
    { startAt: "2027-02-30T10:00:00.000Z" }, { startAt: "2027-01-01T25:00:00.000Z" },
    { endAt: "2027-01-01T10:00:00.000Z" }, { hashtag: "bad tag" }
  ])("rejects invalid input %j before database access", async (invalid) => {
    const response = await request(app).post("/api/admin/events").set("Authorization", "Bearer token").send({ ...input, ...invalid });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("24.15 gives a future event the status \"upcoming\"", async () => {
    const start = new Date(Date.now() + 7 * 86400000);
    const end = new Date(start.getTime() + 3600000);
    const response = await request(app).post("/api/admin/events").set("Authorization", "Bearer token")
      .send({ ...input, startAt: start.toISOString(), endAt: end.toISOString() });
    expect(response.status).toBe(201);
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body)).status).toBe("upcoming");
  });

  it("24.15 gives an event that has already ended the status \"ended\"", async () => {
    const response = await request(app).post("/api/admin/events").set("Authorization", "Bearer token")
      .send({ ...input, startAt: "2020-01-01T10:00:00.000Z", endAt: "2020-01-01T11:00:00.000Z" });
    expect(response.status).toBe(201);
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body)).status).toBe("ended");
  });

  it("24.9 saves the capacity that was entered", async () => {
    await request(app).post("/api/admin/events").set("Authorization", "Bearer token").send({ ...input, capacity: 3 });
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body)).photo_capacity).toBe(3);
  });

  it("rejects a missing or inactive organizer", async () => {
    fetchMock.mockResolvedValue(Response.json(null));
    const response = await request(app).post("/api/admin/events").set("Authorization", "Bearer token").send(input);
    expect(response.status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.get("role")).toBe("eq.organizer");
    expect(url.searchParams.get("is_active")).toBe("eq.true");
  });

  it("returns an error when the database insert fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(async (url) => new URL(String(url)).pathname.endsWith("/staff_users")
      ? Response.json({ id: organizerId })
      : Response.json({ message: "database unavailable" }, { status: 500 }));
    const response = await request(app).post("/api/admin/events").set("Authorization", "Bearer token").send(input);
    expect(response.status).toBe(500);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("lists stored events and their current counts", async () => {
    const response = await request(app).get("/api/admin/events").set("Authorization", "Bearer token");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject([{ id: eventId, participant_count: 2, photo_count: 3 }]);
  });
});

describe("admin organizer creation", () => {
  const token = { Authorization: "Bearer token" };

  beforeEach(() => {
    vi.mocked(auth.createOrganizerAccount).mockResolvedValue({
      id: "new-org-id",
      email: "organizer@example.com",
      fullName: "John Organizer",
      organizationName: "Test Org",
      temporaryPassword: "TempPass123!@#",
      mustChangePassword: true,
      createdAt: "2026-11-30T01:03:59.308Z",
    });
  });

  it("creates an organizer with temporary password", async () => {
    const payload = {
      email: "organizer@example.com",
      fullName: "John Organizer",
      organizationName: "Test Org",
    };

    const response = await request(app).post("/api/admin/organizers").set(token).send(payload);
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      id: "new-org-id",
      email: "organizer@example.com",
      fullName: "John Organizer",
      organizationName: "Test Org",
      mustChangePassword: true,
    });
    expect(response.body.temporaryPassword).toBeDefined();
    expect(typeof response.body.temporaryPassword).toBe("string");
    expect(response.body.temporaryPassword.length).toBeGreaterThan(0);
  });

  it("requires admin role", async () => {
    vi.mocked(auth.currentUser).mockResolvedValue({ ...admin, role: "organizer" });
    const response = await request(app).post("/api/admin/organizers").set(token).send({
      email: "organizer@example.com",
      fullName: "John",
    });
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates email format before database access", async () => {
    const response = await request(app).post("/api/admin/organizers").set(token).send({
      email: "invalid-email",
      fullName: "John",
    });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates required fields", async () => {
    expect((await request(app).post("/api/admin/organizers").set(token).send({
      email: "organizer@example.com",
    })).status).toBe(400);
    expect((await request(app).post("/api/admin/organizers").set(token).send({
      fullName: "John",
    })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows optional organization name", async () => {
    vi.mocked(auth.createOrganizerAccount).mockResolvedValue({
      id: "new-org-id",
      email: "organizer@example.com",
      fullName: "John Organizer",
      organizationName: null,
      temporaryPassword: "TempPass123!@#",
      mustChangePassword: true,
      createdAt: "2026-11-30T01:03:59.308Z",
    });

    const response = await request(app).post("/api/admin/organizers").set(token).send({
      email: "organizer@example.com",
      fullName: "John Organizer",
    });
    expect(response.status).toBe(201);
    expect(response.body.organizationName).toBeNull();
  });

  it("returns 401 without authentication", async () => {
    const response = await request(app).post("/api/admin/organizers").send({
      email: "organizer@example.com",
      fullName: "John",
    });
    expect(response.status).toBe(401);
  });

  it("requires password change on first login", async () => {
    const response = await request(app).post("/api/admin/organizers").set(token).send({
      email: "organizer@example.com",
      fullName: "John",
    });
    expect(response.body.mustChangePassword).toBe(true);
  });
});

describe("26.5 / 26.6 - an edit reaches the organizers' dashboards", () => {
  const orgA = organizerId;
  const orgB = "33333333-3333-4333-8333-333333333333";
  const token = { Authorization: "Bearer token" };
  let rows: typeof saved[];

  // A tiny in-memory stand-in for the events table: PATCH changes the stored row,
  // and GET returns only the rows that match the organizer_id filter.
  beforeEach(() => {
    rows = [{ ...saved, organizer_id: orgA }];
    fetchMock.mockImplementation(async (url, init) => {
      const u = new URL(String(url));
      const path = u.pathname;
      if (path.endsWith("/staff_users")) return Response.json({ id: u.searchParams.get("id")?.replace("eq.", "") });
      if (path.endsWith("/event_stats")) {
        return String(u.searchParams.get("event_id")).startsWith("in.")
          ? Response.json([{ event_id: eventId, participant_count: 2, photo_count: 3 }])
          : Response.json({ participant_count: 2, photo_count: 3 });
      }
      if (path.endsWith("/events") && init?.method === "PATCH") {
        const change = JSON.parse(String(init.body));
        rows = rows.map((row) => ({ ...row, ...change }));
        return Response.json(rows[0]);
      }
      if (path.endsWith("/events")) {
        const owner = u.searchParams.get("organizer_id")?.replace("eq.", "");
        return Response.json(rows.filter((row) => !owner || row.organizer_id === owner));
      }
      throw new Error(`Unexpected request: ${init?.method} ${path}`);
    });
  });

  const asAdmin = () => vi.mocked(auth.currentUser).mockResolvedValue(admin);
  const asOrganizer = (id: string) => vi.mocked(auth.currentUser).mockResolvedValue({ ...admin, id, role: "organizer" as const });
  const dashboard = async (id: string) => {
    asOrganizer(id);
    return (await request(app).get("/api/organizer/events").set(token)).body as { id: string; name: string; location: string }[];
  };

  it("26.5 moves the event from organizer A's dashboard to organizer B's", async () => {
    expect((await dashboard(orgA)).map((e) => e.id)).toEqual([eventId]);
    expect(await dashboard(orgB)).toEqual([]);

    asAdmin();
    const response = await request(app).put(`/api/admin/events/${eventId}`).set(token).send({ ...input, organizerId: orgB });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: eventId, organizer_id: orgB });

    expect(await dashboard(orgA)).toEqual([]);
    expect((await dashboard(orgB)).map((e) => e.id)).toEqual([eventId]);
  });

  it("26.5 refuses to give the event to an organizer who is missing or inactive", async () => {
    asAdmin();
    fetchMock.mockImplementation(async (url) => new URL(String(url)).pathname.endsWith("/staff_users")
      ? Response.json(null) : Response.json({}));
    const response = await request(app).put(`/api/admin/events/${eventId}`).set(token).send({ ...input, organizerId: orgB });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("Choose an active organizer.");
  });

  it("26.6 shows the assigned organizer the new name, venue and times", async () => {
    asAdmin();
    const change = { name: "Renamed Event", venue: "New Venue", startAt: "2027-03-01T09:00:00.000Z", endAt: "2027-03-01T12:00:00.000Z" };
    expect((await request(app).put(`/api/admin/events/${eventId}`).set(token).send({ ...input, ...change })).status).toBe(200);

    const [shown] = await dashboard(orgA);
    expect(shown).toMatchObject({ id: eventId, name: "Renamed Event", location: "New Venue", start_at: change.startAt, end_at: change.endAt });
  });

  it("26.8 keeps the share link when the event is edited", async () => {
    asAdmin();
    const response = await request(app).put(`/api/admin/events/${eventId}`).set(token).send({ ...input, name: "Renamed Event" });
    expect(response.body.share_slug).toBe("public-link");
    expect(response.body.id).toBe(eventId);
  });
});
