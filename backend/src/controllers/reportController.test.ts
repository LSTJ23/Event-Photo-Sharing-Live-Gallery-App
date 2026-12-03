import { createClient } from "@supabase/supabase-js";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { AuthError, type AuthService, type AuthUser } from "./authController.js";

const photoId = "33333333-3333-4333-8333-333333333333";
const reportId = "44444444-4444-4444-8444-444444444444";
const participant: AuthUser = { id: "guest-auth-id", name: "Guest", email: "guest@example.test", role: "participant", mustChangePassword: false };
const organizer: AuthUser = { id: "organizer-id", name: "Organizer", email: "o@example.test", role: "organizer", mustChangePassword: false };
const admin: AuthUser = { id: "admin-id", name: "Admin", email: "a@example.test", role: "admin", mustChangePassword: false };
const auth: AuthService = {
  signIn: vi.fn(),
  joinEvent: vi.fn(),
  currentUser: vi.fn(),
  changePassword: vi.fn(),
  event: vi.fn(),
  createOrganizerAccount: vi.fn()
};
const listed = [{
  id: reportId, event_id: "event-uuid", share_slug: "public-link", event_name: "Event", photo_id: photoId,
  status: "pending", created_at: "2026-12-01T10:00:00.000Z", reviewed_at: null, reviewed_by_role: null,
  shared_by: "Guest", entries: [{ reason: "spam", description: null, created_at: "2026-12-01T10:00:00.000Z" }]
}];

const fetchMock = vi.fn<typeof fetch>();
const client = createClient("http://127.0.0.1:12345", "test-key", {
  global: { fetch: fetchMock }, auth: { persistSession: false }
});
const app = createApp({ query: vi.fn() }, undefined, { auth, supabase: client });
const token = { Authorization: "Bearer token" };
const submitUrl = `/api/events/public-link/photos/${photoId}/reports`;

const rpcCalls = () => fetchMock.mock.calls.map(([url, init]) => ({
  fn: new URL(String(url)).pathname.replace("/rest/v1/rpc/", ""),
  args: JSON.parse(String(init?.body ?? "{}"))
}));
const databaseFails = (message: string) =>
  fetchMock.mockResolvedValue(Response.json({ message, code: "P0001", details: null, hint: null }, { status: 400 }));

beforeEach(() => {
  vi.resetAllMocks();
  fetchMock.mockImplementation(async (url) => {
    const fn = new URL(String(url)).pathname;
    if (fn.endsWith("/rpc/submit_photo_report")) return Response.json(reportId);
    if (fn.endsWith("/rpc/list_photo_reports")) return Response.json(listed);
    if (fn.endsWith("/rpc/review_photo_report")) {
      return Response.json([{ id: reportId, status: "dismissed", reviewed_at: "2026-12-01T11:00:00.000Z", reviewed_by_role: "organizer" }]);
    }
    throw new Error(`Unexpected request: ${fn}`);
  });
});

describe("participants report a photo", () => {
  beforeEach(() => {
    vi.mocked(auth.currentUser).mockResolvedValue(participant);
  });

  it("saves the report for the signed-in participant of that event", async () => {
    const response = await request(app).post(submitUrl).set(token).send({ reason: "not_from_event", description: "  " });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ id: reportId });
    expect(auth.currentUser).toHaveBeenCalledWith("token", "public-link");
    expect(rpcCalls()).toEqual([{
      fn: "submit_photo_report",
      args: { p_share_slug: "public-link", p_photo_id: photoId, p_auth_user_id: "guest-auth-id", p_reason: "not_from_event", p_description: null }
    }]);
  });

  it("trims the description and requires one for other", async () => {
    expect((await request(app).post(submitUrl).set(token).send({ reason: "other", description: " " })).status).toBe(400);
    const response = await request(app).post(submitUrl).set(token).send({ reason: "other", description: " Blurry " });
    expect(response.status).toBe(201);
    expect(rpcCalls()[0].args.p_description).toBe("Blurry");
  });

  it.each([
    [{ reason: "nope" }, "Choose a reason."],
    [{}, "Choose a reason."],
    [{ reason: "spam", description: 5 }, "Invalid description."],
    [{ reason: "spam", description: "x".repeat(201) }, "Keep the description under 200 characters."]
  ])("rejects %j", async (body, message) => {
    const response = await request(app).post(submitUrl).set(token).send(body);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires a sign-in, a participant, and a real photo id", async () => {
    expect((await request(app).post(submitUrl).send({ reason: "spam" })).status).toBe(401);
    expect((await request(app).post("/api/events/public-link/photos/sample-9/reports").set(token).send({ reason: "spam" })).status).toBe(404);
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    expect((await request(app).post(submitUrl).set(token).send({ reason: "spam" })).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses people who have not joined the event", async () => {
    vi.mocked(auth.currentUser).mockRejectedValue(new AuthError(403, "Join this event first."));
    const response = await request(app).post(submitUrl).set(token).send({ reason: "spam" });
    expect(response.status).toBe(403);
    expect(response.body.error).toBe("Join this event first.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["REPORT_ALREADY_SENT", 409, "You already reported this photo."],
    ["REPORT_PHOTO_NOT_FOUND", 404, "Photo not found."],
    ["REPORT_NOT_PARTICIPANT", 403, "Join this event first."],
    ["REPORT_EVENT_NOT_FOUND", 404, "Event not found."]
  ])("turns %s from the database into %i", async (code, status, message) => {
    databaseFails(code);
    const response = await request(app).post(submitUrl).set(token).send({ reason: "spam" });
    expect(response.status).toBe(status);
    expect(response.body.error).toBe(message);
  });

  it("hides unexpected database errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    databaseFails("connection lost");
    const response = await request(app).post(submitUrl).set(token).send({ reason: "spam" });
    expect(response.status).toBe(500);
    expect(response.body.error).toBe("Report service is temporarily unavailable.");
  });
});

describe("staff review reports", () => {
  it.each([
    ["organizer", organizer],
    ["admin", admin]
  ] as const)("lists reports for the signed-in %s", async (role, user) => {
    vi.mocked(auth.currentUser).mockResolvedValue(user);
    const response = await request(app).get(`/api/${role}/reports`).set(token);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(listed);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(rpcCalls()).toEqual([{ fn: "list_photo_reports", args: { p_staff_id: user.id } }]);
  });

  it.each([
    ["organizer", organizer],
    ["admin", admin]
  ] as const)("lets the %s dismiss, resolve or reopen a report", async (role, user) => {
    vi.mocked(auth.currentUser).mockResolvedValue(user);
    for (const status of ["dismissed", "resolved", "pending"]) {
      const response = await request(app).patch(`/api/${role}/reports/${reportId}`).set(token).send({ status });
      expect(response.status).toBe(200);
    }
    expect(rpcCalls().map((c) => c.args)).toEqual(["dismissed", "resolved", "pending"].map((status) => ({
      p_report_id: reportId, p_staff_id: user.id, p_status: status
    })));
  });

  it("rejects bad statuses and ids before reaching the database", async () => {
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    expect((await request(app).patch(`/api/organizer/reports/${reportId}`).set(token).send({ status: "deleted" })).status).toBe(400);
    expect((await request(app).patch("/api/organizer/reports/1").set(token).send({ status: "dismissed" })).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 404 for a report in another organizer's event", async () => {
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    databaseFails("REPORT_NOT_FOUND");
    const response = await request(app).patch(`/api/organizer/reports/${reportId}`).set(token).send({ status: "dismissed" });
    expect(response.status).toBe(404);
    expect(response.body.error).toBe("Report not found.");
  });

  it("keeps each role to its own routes, and requires a changed password", async () => {
    vi.mocked(auth.currentUser).mockResolvedValue(organizer);
    expect((await request(app).get("/api/admin/reports").set(token)).status).toBe(403);
    vi.mocked(auth.currentUser).mockResolvedValue(admin);
    expect((await request(app).get("/api/organizer/reports").set(token)).status).toBe(403);
    vi.mocked(auth.currentUser).mockResolvedValue(participant);
    expect((await request(app).get("/api/organizer/reports").set(token)).status).toBe(403);
    vi.mocked(auth.currentUser).mockResolvedValue({ ...admin, mustChangePassword: true });
    expect((await request(app).patch(`/api/admin/reports/${reportId}`).set(token).send({ status: "dismissed" })).status).toBe(403);
    expect((await request(app).get("/api/admin/reports")).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
