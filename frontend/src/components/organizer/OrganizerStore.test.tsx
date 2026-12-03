// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { listOrganizerEvents, setOrganizerEventArchived } = vi.hoisted(() => ({
  listOrganizerEvents: vi.fn(), setOrganizerEventArchived: vi.fn()
}));
vi.mock("@/lib/organizerApi", () => ({ listOrganizerEvents, setOrganizerEventArchived }));
const { listReports, reviewReport, removePhotos, photos } = vi.hoisted(() => ({
  listReports: vi.fn(), reviewReport: vi.fn(), removePhotos: vi.fn(), photos: { mock: false }
}));
vi.mock("@/lib/reportApi", async (actual) => ({ ...(await actual<object>()), listReports, reviewReport }));
vi.mock("@/lib/api", () => ({
  get PHOTOS_ARE_MOCK() { return photos.mock; },
  removePhotos
}));

import { OrganizerDataGate, OrganizerStoreProvider, useOrganizerStore } from "./OrganizerStore";

function Names() {
  const { events, reports, archiveEvent } = useOrganizerStore();
  return (
    <>
      <p>{events.map((e) => `${e.name}${e.archived ? " (archived)" : ""}`).join(",") || "none"} / {reports.length} reports</p>
      <button onClick={() => archiveEvent("slug")}>Archive</button>
    </>
  );
}

const wrap = () => render(
  <OrganizerStoreProvider><OrganizerDataGate><Names /></OrganizerDataGate></OrganizerStoreProvider>
);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_USE_MOCK_API", "false");
  listReports.mockResolvedValue([]);
  photos.mock = false;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("organizer store", () => {
  it("shows only the organizer's saved events, never the sample events", async () => {
    listOrganizerEvents.mockResolvedValue([{ id: "slug", name: "My Gala" }]);
    wrap();
    expect(screen.getByText("Loading your events…")).toBeTruthy();
    expect(await screen.findByText("My Gala / 0 reports")).toBeTruthy();
    expect(screen.queryByText(/DLSU/)).toBeNull();
  });

  it("archives through the API and only then marks the event archived", async () => {
    listOrganizerEvents.mockResolvedValue([{ id: "slug", name: "My Gala" }]);
    setOrganizerEventArchived.mockResolvedValue({ id: "slug", name: "My Gala", archived: true });
    wrap();
    await screen.findByText("My Gala / 0 reports");
    fireEvent.click(screen.getByText("Archive"));
    expect(await screen.findByText("My Gala (archived) / 0 reports")).toBeTruthy();
    expect(setOrganizerEventArchived).toHaveBeenCalledWith("slug", true);
  });

  it("keeps the event unarchived when the server refuses", async () => {
    listOrganizerEvents.mockResolvedValue([{ id: "slug", name: "My Gala" }]);
    setOrganizerEventArchived.mockRejectedValue(new Error("Event not found, or it has not ended yet."));
    wrap();
    await screen.findByText("My Gala / 0 reports");
    fireEvent.click(screen.getByText("Archive"));
    await waitFor(() => expect(setOrganizerEventArchived).toHaveBeenCalled());
    expect(screen.getByText("My Gala / 0 reports")).toBeTruthy();
  });

  it("shows an empty list when the organizer has no events", async () => {
    listOrganizerEvents.mockResolvedValue([]);
    wrap();
    expect(await screen.findByText("none / 0 reports")).toBeTruthy();
  });

  it("still shows the events when reported photos fail to load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    listOrganizerEvents.mockResolvedValue([{ id: "slug", name: "My Gala" }]);
    listReports.mockRejectedValue(new Error("down"));
    wrap();
    expect(await screen.findByText("My Gala / 0 reports")).toBeTruthy();
  });

  it("shows a readable error instead of sample data when loading fails", async () => {
    listOrganizerEvents.mockRejectedValue(new Error("Cannot reach the server. Check your connection and try again."));
    wrap();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Cannot reach the server"));
    expect(screen.queryByText(/DLSU/)).toBeNull();
  });
});

const row = {
  id: "report-uuid", event_id: "event-uuid", share_slug: "slug", event_name: "My Gala", photo_id: "photo-uuid",
  status: "pending", created_at: new Date().toISOString(), reviewed_at: null, reviewed_by_role: null,
  shared_by: "Ana", entries: [{ reason: "not_from_event", description: null, created_at: new Date().toISOString() }]
};

function Reports() {
  const { reports, keepReport, deleteReportedPhoto } = useOrganizerStore();
  const [error, setError] = useState("");
  return (
    <>
      <p>{reports.map((r) => `${r.id}:${r.state}:${r.reason}:${r.entries.map((e) => e.by).join("|")}`).join(",") || "no reports"}</p>
      <p>{error}</p>
      <button onClick={() => keepReport("report-uuid")}>Keep</button>
      <button onClick={() => deleteReportedPhoto("report-uuid").catch((e: Error) => setError(e.message))}>Delete</button>
    </>
  );
}

describe("organizer store: reported photos", () => {
  const wrapReports = () => render(<OrganizerStoreProvider><Reports /></OrganizerStoreProvider>);

  beforeEach(() => {
    listOrganizerEvents.mockResolvedValue([{ id: "slug", name: "My Gala" }]);
    listReports.mockResolvedValue([row]);
    reviewReport.mockResolvedValue(undefined);
    removePhotos.mockResolvedValue(undefined);
  });

  it("loads the organizer's reports with anonymous reporters and readable reasons", async () => {
    wrapReports();
    expect(await screen.findByText("report-uuid:open:Not from this event:Anonymous")).toBeTruthy();
    expect(listReports).toHaveBeenCalledWith("organizer");
  });

  it("keeps a photo by dismissing its report", async () => {
    wrapReports();
    await screen.findByText(/report-uuid:open/);
    fireEvent.click(screen.getByText("Keep"));
    expect(await screen.findByText(/report-uuid:kept/)).toBeTruthy();
    expect(reviewReport).toHaveBeenCalledWith("organizer", "report-uuid", "dismissed");
  });

  it("leaves the report open when the server refuses to keep it", async () => {
    reviewReport.mockRejectedValue(new Error("Report not found."));
    wrapReports();
    await screen.findByText(/report-uuid:open/);
    fireEvent.click(screen.getByText("Keep"));
    await waitFor(() => expect(reviewReport).toHaveBeenCalled());
    expect(screen.getByText(/report-uuid:open/)).toBeTruthy();
  });

  it("resolves the report, then deletes the photo with the gallery's deletion", async () => {
    wrapReports();
    await screen.findByText(/report-uuid:open/);
    fireEvent.click(screen.getByText("Delete"));
    expect(await screen.findByText(/report-uuid:deleted/)).toBeTruthy();
    expect(reviewReport).toHaveBeenCalledWith("organizer", "report-uuid", "resolved");
    expect(removePhotos).toHaveBeenCalledWith("slug", ["photo-uuid"]);
    expect(reviewReport.mock.invocationCallOrder[0]).toBeLessThan(removePhotos.mock.invocationCallOrder[0]);
  });

  it("reopens the report when the photo could not be deleted", async () => {
    removePhotos.mockRejectedValue(new Error("Removing photo failed"));
    wrapReports();
    await screen.findByText(/report-uuid:open/);
    fireEvent.click(screen.getByText("Delete"));
    expect(await screen.findByText("Removing photo failed")).toBeTruthy();
    expect(reviewReport).toHaveBeenLastCalledWith("organizer", "report-uuid", "pending");
    expect(screen.getByText(/report-uuid:open/)).toBeTruthy();
  });

  it("refuses to delete while photos are still the mock, so nothing is resolved by mistake", async () => {
    photos.mock = true;
    wrapReports();
    await screen.findByText(/report-uuid:open/);
    fireEvent.click(screen.getByText("Delete"));
    expect(await screen.findByText("Deleting photos isn't available yet.")).toBeTruthy();
    expect(reviewReport).not.toHaveBeenCalled();
    expect(removePhotos).not.toHaveBeenCalled();
  });
});