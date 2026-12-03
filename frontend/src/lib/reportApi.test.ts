import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("./adminApi", () => ({ request }));

import { listReports, reviewReport, submitPhotoReport, timeAgo, toAdminReport, toPhotoReport, type ReportRow } from "./reportApi";
import { REPORT_REASONS, REPORT_REASON_CODES, reasonLabel } from "./reportReasons";

const now = Date.parse("2026-12-01T12:00:00.000Z");
const row: ReportRow = {
  id: "report-uuid",
  event_id: "event-uuid",
  share_slug: "public-link",
  event_name: "Gala",
  photo_id: "photo-uuid",
  status: "pending",
  created_at: "2026-12-01T10:00:00.000Z",
  reviewed_at: null,
  reviewed_by_role: null,
  shared_by: "Ana",
  entries: [
    { reason: "other", description: "Blurry", created_at: "2026-12-01T11:25:00.000Z" },
    { reason: "spam", description: null, created_at: "2026-12-01T11:00:00.000Z" },
    { reason: "spam", description: null, created_at: "2026-12-01T10:00:00.000Z" }
  ]
};

beforeEach(() => request.mockReset());

describe("report reasons", () => {
  it("map every dropdown reason to a database value and back", () => {
    for (const label of REPORT_REASONS) expect(reasonLabel(REPORT_REASON_CODES[label])).toBe(label);
    expect(REPORT_REASON_CODES["Not from this event"]).toBe("not_from_event");
    expect(reasonLabel("something_new")).toBe("something_new");
  });
});

describe("timeAgo", () => {
  it.each([
    ["2026-12-01T11:59:40.000Z", "Just now"],
    ["2026-12-01T11:25:00.000Z", "35 min ago"],
    ["2026-12-01T10:00:00.000Z", "2 h ago"],
    ["2026-11-30T10:00:00.000Z", "Yesterday"],
    ["2026-11-20T10:00:00.000Z", "Nov 20, 2026"],
    ["not a date", ""]
  ])("%s is %s", (iso, text) => expect(timeAgo(iso, now)).toBe(text));
});

describe("toPhotoReport (organizer)", () => {
  it("uses the share link as the event id and never names reporters", () => {
    const report = toPhotoReport(row, now);
    expect(report).toMatchObject({
      id: "report-uuid", eventId: "public-link", galleryPhotoId: "photo-uuid",
      reason: "Spam", time: "2 h ago", sharedBy: "Ana", state: "open", unread: true
    });
    expect(report.entries).toEqual([
      { by: "Anonymous", reason: "Other", details: "Blurry", time: "35 min ago" },
      { by: "Anonymous", reason: "Spam", time: "1 h ago" },
      { by: "Anonymous", reason: "Spam", time: "2 h ago" }
    ]);
  });

  it.each([
    ["pending", "open"],
    ["dismissed", "kept"],
    ["resolved", "deleted"]
  ] as const)("shows %s as %s", (status, state) => {
    const report = toPhotoReport({ ...row, status }, now);
    expect(report.state).toBe(state);
    expect(report.unread).toBe(status === "pending");
  });
});

describe("toAdminReport", () => {
  it("uses the event's database id and counts the reporters", () => {
    expect(toAdminReport(row, now)).toMatchObject({
      id: "report-uuid", eventId: "event-uuid", photoId: "photo-uuid", count: 3, reason: "Spam", state: "waiting"
    });
  });

  it("says who decided", () => {
    const reviewed = { ...row, reviewed_at: "2026-12-01T11:59:50.000Z" };
    expect(toAdminReport({ ...reviewed, status: "dismissed", reviewed_by_role: "admin" }, now))
      .toMatchObject({ state: "kept", decidedByAdmin: true, decidedAt: "Just now" });
    expect(toAdminReport({ ...reviewed, status: "resolved", reviewed_by_role: "admin" }, now))
      .toMatchObject({ state: "removed", removedByAdmin: true });
    const byOrganizer = toAdminReport({ ...reviewed, status: "dismissed", reviewed_by_role: "organizer" }, now);
    expect(byOrganizer.state).toBe("kept");
    expect(byOrganizer.decidedByAdmin).toBeUndefined();
  });
});

describe("API calls", () => {
  it("sends the database reason and a trimmed description", async () => {
    request.mockResolvedValue({ id: "report-uuid" });
    await submitPhotoReport("public-link", "photo-uuid", { reason: "Not from this event", details: "  " });
    await submitPhotoReport("public link", "photo-uuid", { reason: "Other", details: " Blurry " });
    expect(request.mock.calls).toEqual([
      ["/api/events/public-link/photos/photo-uuid/reports", { method: "POST", body: JSON.stringify({ reason: "not_from_event", description: null }) }],
      ["/api/events/public%20link/photos/photo-uuid/reports", { method: "POST", body: JSON.stringify({ reason: "other", description: "Blurry" }) }]
    ]);
  });

  it("refuses a reason that is not in the dropdown", async () => {
    await expect(submitPhotoReport("public-link", "photo-uuid", { reason: "Made up" })).rejects.toThrow("Choose a reason.");
    expect(request).not.toHaveBeenCalled();
  });

  it("lists and reviews reports for the right dashboard", async () => {
    request.mockResolvedValue([]);
    await listReports("admin");
    await reviewReport("organizer", "report-uuid", "dismissed");
    expect(request.mock.calls).toEqual([
      ["/api/admin/reports"],
      ["/api/organizer/reports/report-uuid", { method: "PATCH", body: JSON.stringify({ status: "dismissed" }) }]
    ]);
  });
});
