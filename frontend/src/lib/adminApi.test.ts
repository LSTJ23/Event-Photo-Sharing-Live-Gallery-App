import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("./supabase", () => ({ getSupabase: () => ({ auth: { getSession } }) }));

import { createEvent, createOrganizer, deleteEvent, listEvents, updateEvent } from "./adminApi";

const form = {
  name: "Event", venue: "Venue", organizerId: "organizer", hashtag: "Event",
  capacity: "100", date: "2027-01-01", time: "18:00", endDate: "2027-01-02", endTime: "01:00"
};
const row = {
  id: "uuid", organizer_id: "organizer", name: "Event", location: "Venue", hashtag: "Event",
  start_at: new Date("2027-01-01T18:00:00").toISOString(),
  end_at: new Date("2027-01-02T01:00:00").toISOString(), photo_capacity: 100,
  share_slug: "public-link", share_link_active: true, archived_at: null,
  participant_count: 0, photo_count: 0
};

beforeEach(() => {
  getSession.mockResolvedValue({ data: { session: { access_token: "access" } }, error: null });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("admin event API", () => {
  it("sends the signed-in session and local times as UTC instants", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => row });
    vi.stubGlobal("fetch", fetch);
    const event = await createEvent(form);
    expect(fetch).toHaveBeenCalledWith("/api/admin/events", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ Authorization: "Bearer access" })
    }));
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.startAt).toBe(row.start_at);
    expect(body.endAt).toBe(row.end_at);
    expect(event).toMatchObject({ id: "uuid", date: form.date, time: form.time, shareSlug: "public-link" });
  });

  it("surfaces API failures rather than creating a local event", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false, status: 500, json: async () => ({ error: "Database unavailable." })
    }));
    await expect(createEvent(form)).rejects.toThrow("Database unavailable.");
  });

  it("never exposes raw JSON parse errors or network errors", async () => {
    const bad = { ok: false, status: 502, json: async () => { throw new SyntaxError("Unexpected token < in JSON"); } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(bad));
    await expect(createEvent(form)).rejects.toThrow(/could not complete the request \(502\)/);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(createEvent(form)).rejects.toThrow("Cannot reach the server");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => { throw new SyntaxError("x"); } }));
    await expect(createEvent(form)).rejects.toThrow("unreadable response");
  });

  it("loads stored events and converts timestamps back to local time", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => [row] }));
    const events = await listEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: "uuid", date: form.date, time: form.time, endDate: form.endDate, endTime: form.endTime });
  });

  it("updates with PUT and deletes without expecting a JSON body", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => row })
      .mockResolvedValueOnce({ ok: true, status: 204, json: async () => { throw new SyntaxError("empty"); } });
    vi.stubGlobal("fetch", fetch);
    await updateEvent("uuid", form);
    expect(fetch).toHaveBeenNthCalledWith(1, "/api/admin/events/uuid", expect.objectContaining({ method: "PUT" }));
    await expect(deleteEvent("uuid")).resolves.toBeUndefined();
    expect(fetch).toHaveBeenNthCalledWith(2, "/api/admin/events/uuid", expect.objectContaining({ method: "DELETE" }));
  });

  it("does not submit without a session", async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(createEvent(form)).rejects.toThrow("Please sign in again.");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("admin organizer API", () => {
  it("creates an organizer with the form data mapped to request fields", async () => {
    const response = {
      id: "org-id",
      email: "test@example.com",
      fullName: "Test Person",
      organizationName: "Test Org",
      temporaryPassword: "TempPass123!@#",
      mustChangePassword: true,
      createdAt: new Date().toISOString()
    };
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => response });
    vi.stubGlobal("fetch", fetch);
    const form = { org: "Test Org", person: "Test Person", email: "TEST@EXAMPLE.COM" };
    const result = await createOrganizer(form);
    expect(fetch).toHaveBeenCalledWith("/api/admin/organizers", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ Authorization: "Bearer access" })
    }));
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body).toEqual({
      email: "test@example.com",
      fullName: "Test Person",
      organizationName: "Test Org"
    });
    expect(result).toEqual(response);
  });

  it("surfaces API failures when creating an organizer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false, status: 409, json: async () => ({ error: "An organizer with this email already exists." })
    }));
    const form = { org: "Test Org", person: "Test Person", email: "test@example.com" };
    await expect(createOrganizer(form)).rejects.toThrow("An organizer with this email already exists.");
  });

  it("does not create an organizer without a session", async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const form = { org: "Test Org", person: "Test Person", email: "test@example.com" };
    await expect(createOrganizer(form)).rejects.toThrow("Please sign in again.");
    expect(fetch).not.toHaveBeenCalled();
  });
});
