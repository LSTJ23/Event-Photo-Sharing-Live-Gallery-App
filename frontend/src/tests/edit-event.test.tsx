// @vitest-environment jsdom
// User Story 26 - Admin edits an event (the Edit Event page, /admin/events/[id]/edit).
//   26.5   choosing a different organizer is sent to the server
//   26.10  a failed save shows an error and the old details remain
//   26.11  only admins can open the page (the admin layout guard)
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminEvent, Organizer } from "@/lib/adminData";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useParams: () => ({ id: "ev-1" }),
  usePathname: () => "/admin/events/ev-1/edit",
  useSearchParams: () => new URLSearchParams()
}));

const api = vi.hoisted(() => ({
  listEvents: vi.fn(), listOrganizers: vi.fn(), createEvent: vi.fn(),
  updateEvent: vi.fn(), deleteEvent: vi.fn(), setEventArchived: vi.fn()
}));
vi.mock("@/lib/adminApi", () => api);

const session = vi.hoisted(() => ({ state: { status: "loading" } as { status: string; user?: unknown } }));
vi.mock("@/components/useCurrentUser", () => ({ useCurrentUser: () => session.state }));

import EditEventPage from "@/app/admin/events/[id]/edit/page";
import AdminLayout from "@/app/admin/layout";
import { AdminStoreProvider, useAdminStore } from "@/components/admin/AdminStore";

const organizers: Organizer[] = [
  { id: "org-a", org: "DLSU CSO", person: "Ana Cruz", email: "ana@example.test", status: "active" },
  { id: "org-b", org: "Green Club", person: "Ben Lim", email: "ben@example.test", status: "active" }
];
const event: AdminEvent = {
  id: "ev-1", name: "Org Week", venue: "Henry Sy Hall", organizerId: "org-a", hashtag: "", capacity: 200,
  date: "2099-01-01", time: "10:00", endDate: "2099-01-01", endTime: "12:00",
  status: "UPCOMING", participants: 0, photoCount: 0, covers: [], shareSlug: "slug-one"
};

function Saved() {
  const { getEvent, toast } = useAdminStore();
  const e = getEvent("ev-1");
  return (
    <>
      <p data-testid="saved-name">{e?.name}</p>
      <p data-testid="saved-organizer">{e?.organizerId}</p>
      <p data-testid="toast">{toast}</p>
    </>
  );
}

async function openEdit() {
  api.listEvents.mockResolvedValue([event]);
  api.listOrganizers.mockResolvedValue(organizers);
  render(<AdminStoreProvider><EditEventPage /><Saved /></AdminStoreProvider>);
  await screen.findByRole("heading", { name: "Edit Event" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
}

beforeEach(() => {
  vi.resetAllMocks();
  session.state = { status: "loading" };
});

describe("26.5 - reassigning the organizer", () => {
  it("sends the newly chosen organizer to the server and returns to the list", async () => {
    const user = userEvent.setup();
    api.updateEvent.mockResolvedValue({ ...event, organizerId: "org-b" });
    await openEdit();
    expect(screen.getByLabelText(/Organizer/)).toHaveValue("org-a");

    await user.selectOptions(screen.getByLabelText(/Organizer/), "org-b");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(api.updateEvent).toHaveBeenCalledWith("ev-1", expect.objectContaining({ organizerId: "org-b" })));
    await waitFor(() => expect(screen.getByTestId("saved-organizer")).toHaveTextContent("org-b"));
    expect(router.push).toHaveBeenCalledWith("/admin/events");
  });
});

describe("26.10 - a failed save", () => {
  it("shows an error, keeps what was typed, and leaves the saved event unchanged", async () => {
    const user = userEvent.setup();
    api.updateEvent.mockRejectedValue(new Error("Event service is temporarily unavailable."));
    await openEdit();

    const name = screen.getByLabelText(/Event name/);
    await user.clear(name);
    await user.type(name, "Renamed Event");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Event service is temporarily unavailable.");
    expect(router.push).not.toHaveBeenCalled();
    expect(name).toHaveValue("Renamed Event"); // the form keeps what was typed so it can be retried
    expect(screen.getByTestId("saved-name")).toHaveTextContent("Org Week"); // the event itself still has its old details
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("saves on a second try once the server is back", async () => {
    const user = userEvent.setup();
    api.updateEvent.mockRejectedValueOnce(new Error("Event service is temporarily unavailable."));
    api.updateEvent.mockResolvedValueOnce({ ...event, name: "Renamed Event" });
    await openEdit();
    const name = screen.getByLabelText(/Event name/);
    await user.clear(name);
    await user.type(name, "Renamed Event");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.getByTestId("saved-name")).toHaveTextContent("Renamed Event"));
    expect(router.push).toHaveBeenCalledWith("/admin/events");
  });
});

describe("26.11 - admin only", () => {
  const renderLayout = () => render(<AdminLayout><p>edit event content</p></AdminLayout>);
  beforeEach(() => {
    api.listEvents.mockResolvedValue([]);
    api.listOrganizers.mockResolvedValue([]);
  });

  it("blocks an organizer", () => {
    session.state = { status: "ready", user: { id: "o", name: "EO", email: "eo@example.test", role: "organizer", mustChangePassword: false } };
    renderLayout();
    expect(screen.getByRole("heading", { name: "This page is for admins" })).toBeInTheDocument();
    expect(screen.queryByText("edit event content")).not.toBeInTheDocument();
  });

  it("shows a signed-out visitor a login link and no content", () => {
    session.state = { status: "signedOut" };
    renderLayout();
    expect(screen.getByRole("link", { name: "Go to login" })).toHaveAttribute("href", "/portal");
    expect(screen.queryByText("edit event content")).not.toBeInTheDocument();
  });
});
