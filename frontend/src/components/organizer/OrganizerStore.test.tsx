// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { listOrganizerEvents, setOrganizerEventArchived } = vi.hoisted(() => ({
  listOrganizerEvents: vi.fn(), setOrganizerEventArchived: vi.fn()
}));
vi.mock("@/lib/organizerApi", () => ({ listOrganizerEvents, setOrganizerEventArchived }));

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

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_USE_MOCK_API", "false"));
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

  it("shows a readable error instead of sample data when loading fails", async () => {
    listOrganizerEvents.mockRejectedValue(new Error("Cannot reach the server. Check your connection and try again."));
    wrap();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Cannot reach the server"));
    expect(screen.queryByText(/DLSU/)).toBeNull();
  });
});
