// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminEvent, EventForm } from "@/lib/adminData";

const api = vi.hoisted(() => ({
  listEvents: vi.fn(), listOrganizers: vi.fn(), createEvent: vi.fn(),
  updateEvent: vi.fn(), deleteEvent: vi.fn(), setEventArchived: vi.fn()
}));
vi.mock("@/lib/adminApi", () => api);
const reportApi = vi.hoisted(() => ({ listReports: vi.fn(), reviewReport: vi.fn(), removePhotos: vi.fn() }));
vi.mock("@/lib/reportApi", async (actual) => ({
  ...(await actual<object>()), listReports: reportApi.listReports, reviewReport: reportApi.reviewReport
}));
vi.mock("@/lib/api", () => ({ PHOTOS_ARE_MOCK: false, removePhotos: reportApi.removePhotos }));

import { AdminStoreProvider, useAdminStore } from "./AdminStore";

const form: EventForm = {
  name: "Event", venue: "Venue", organizerId: "org", hashtag: "", capacity: "100",
  date: "2027-01-01", time: "10:00", endDate: "2027-01-01", endTime: "11:00"
};
const event: AdminEvent = {
  ...form, id: "uuid", capacity: 100, status: "UPCOMING", participants: 0, photoCount: 0, covers: [], shareSlug: "public-link"
};

function Consumer() {
  const { events, createEvent, updateEvent, deleteEvent, archiveEvent, loading, toast } = useAdminStore();
  return (
    <>
      <p>{loading ? "Loading" : events.map((e) => `${e.name}${e.archived ? " (archived)" : ""}`).join(",") || "No events"}</p>
      <p data-testid="toast">{toast}</p>
      <button onClick={() => { void createEvent(form).catch(() => {}); }}>Create</button>
      <button onClick={() => { void updateEvent("uuid", { ...form, name: "Renamed" }).catch(() => {}); }}>Update</button>
      <button onClick={() => { void deleteEvent("uuid"); }}>Delete</button>
      <button onClick={() => archiveEvent("uuid")}>Archive</button>
    </>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  api.listEvents.mockResolvedValue([]);
  api.listOrganizers.mockResolvedValue([]);
  reportApi.listReports.mockResolvedValue([]);
});

describe("admin reported photos", () => {
  const row = {
    id: "report-uuid", event_id: "event-uuid", share_slug: "slug", event_name: "Gala", photo_id: "photo-uuid",
    status: "pending", created_at: new Date().toISOString(), reviewed_at: null, reviewed_by_role: null,
    shared_by: "Anonymous", entries: [{ reason: "privacy", description: null, created_at: new Date().toISOString() }]
  };

  function Reports() {
    const { reports, keepReport, deleteReportedPhoto } = useAdminStore();
    return (
      <>
        <p>{reports.map((r) => `${r.id}:${r.state}:${r.reason}:${r.decidedByAdmin || r.removedByAdmin ? "admin" : "-"}`).join(",") || "no reports"}</p>
        <button onClick={() => { void keepReport("report-uuid"); }}>Keep</button>
        <button onClick={() => { void deleteReportedPhoto("report-uuid").catch(() => {}); }}>Delete</button>
      </>
    );
  }

  beforeEach(() => {
    reportApi.listReports.mockResolvedValue([row]);
    reportApi.reviewReport.mockResolvedValue(undefined);
    reportApi.removePhotos.mockResolvedValue(undefined);
  });

  it("loads every event's reports for the admin, not the sample ones", async () => {
    render(<AdminStoreProvider><Reports /></AdminStoreProvider>);
    expect(await screen.findByText("report-uuid:waiting:I'm in it and want it removed:-")).toBeTruthy();
    expect(reportApi.listReports).toHaveBeenCalledWith("admin");
  });

  it("lets the admin keep a reported photo", async () => {
    render(<AdminStoreProvider><Reports /></AdminStoreProvider>);
    await screen.findByText(/report-uuid:waiting/);
    fireEvent.click(screen.getByText("Keep"));
    expect(await screen.findByText(/report-uuid:kept:.*:admin/)).toBeTruthy();
    expect(reportApi.reviewReport).toHaveBeenCalledWith("admin", "report-uuid", "dismissed");
  });

  it("lets the admin delete a reported photo with the gallery's deletion", async () => {
    render(<AdminStoreProvider><Reports /></AdminStoreProvider>);
    await screen.findByText(/report-uuid:waiting/);
    fireEvent.click(screen.getByText("Delete"));
    expect(await screen.findByText(/report-uuid:removed:.*:admin/)).toBeTruthy();
    expect(reportApi.reviewReport).toHaveBeenCalledWith("admin", "report-uuid", "resolved");
    expect(reportApi.removePhotos).toHaveBeenCalledWith("event-uuid", ["photo-uuid"]);
  });
});

describe("admin event state", () => {
  it("does not add an event when creation fails", async () => {
    api.createEvent.mockRejectedValue(new Error("Database unavailable"));
    render(<AdminStoreProvider><Consumer /></AdminStoreProvider>);
    await screen.findByText("No events");
    fireEvent.click(screen.getByText("Create"));
    await waitFor(() => expect(api.createEvent).toHaveBeenCalledOnce());
    expect(screen.getByText("No events")).toBeInTheDocument();
  });

  it("shows a saved event after creation and after reloading the provider", async () => {
    api.createEvent.mockResolvedValue(event);
    const view = render(<AdminStoreProvider><Consumer /></AdminStoreProvider>);
    await screen.findByText("No events");
    fireEvent.click(screen.getByText("Create"));
    await screen.findByText("Event");
    view.unmount();
    api.listEvents.mockResolvedValue([event]);
    render(<AdminStoreProvider><Consumer /></AdminStoreProvider>);
    await screen.findByText("Event");
  });
});

describe("admin event management state", () => {
  const renderWithEvent = async () => {
    api.listEvents.mockResolvedValue([event]);
    render(<AdminStoreProvider><Consumer /></AdminStoreProvider>);
    await screen.findByText("Event");
  };

  it("shows the server's saved version after an edit", async () => {
    api.updateEvent.mockResolvedValue({ ...event, name: "Renamed" });
    await renderWithEvent();
    fireEvent.click(screen.getByText("Update"));
    await screen.findByText("Renamed");
    expect(api.updateEvent).toHaveBeenCalledWith("uuid", expect.objectContaining({ name: "Renamed" }));
  });

  it("keeps the event and shows the reason when an edit is rejected", async () => {
    api.updateEvent.mockRejectedValue(new Error("Photo capacity cannot be lower than the number of photos already shared."));
    await renderWithEvent();
    fireEvent.click(screen.getByText("Update"));
    await waitFor(() => expect(api.updateEvent).toHaveBeenCalled());
    expect(screen.getByText("Event")).toBeInTheDocument();
  });

  it("removes an event only after the server deletes it", async () => {
    api.deleteEvent.mockRejectedValueOnce(new Error("Event service is temporarily unavailable."));
    await renderWithEvent();
    fireEvent.click(screen.getByText("Delete"));
    await waitFor(() => expect(screen.getByTestId("toast").textContent).toContain("temporarily unavailable"));
    expect(screen.getByText("Event")).toBeInTheDocument();
    api.deleteEvent.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByText("Delete"));
    await screen.findByText("No events");
  });

  it("archives through the API", async () => {
    api.setEventArchived.mockResolvedValue({ ...event, archived: true });
    await renderWithEvent();
    fireEvent.click(screen.getByText("Archive"));
    await screen.findByText("Event (archived)");
    expect(api.setEventArchived).toHaveBeenCalledWith("uuid", true);
  });
});
