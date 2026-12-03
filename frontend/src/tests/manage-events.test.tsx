// @vitest-environment jsdom
// User Story 25 - Admin manages events (the Manage Events page, /admin/events).
//   25.1  every event from every organizer is listed, with its action buttons
//   25.2 - 25.4  Edit, Gallery and the share link / QR code belong to the card they are on
//   25.5 - 25.8  search (partial match, ignores case, clearing, no match)
//   25.9  empty state
//   25.10 the Create event button
//   25.11 only admins can open the page
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminEvent, Organizer } from "@/lib/adminData";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/admin/events",
  useSearchParams: () => new URLSearchParams()
}));

const api = vi.hoisted(() => ({
  listEvents: vi.fn(), listOrganizers: vi.fn(), createEvent: vi.fn(),
  updateEvent: vi.fn(), deleteEvent: vi.fn(), setEventArchived: vi.fn()
}));
vi.mock("@/lib/adminApi", () => api);

const session = vi.hoisted(() => ({ state: { status: "loading" } as { status: string; user?: unknown } }));
vi.mock("@/components/useCurrentUser", () => ({ useCurrentUser: () => session.state }));

import ManageEventsPage from "@/app/admin/events/page";
import AdminLayout from "@/app/admin/layout";
import { AdminStoreProvider } from "@/components/admin/AdminStore";

const organizers: Organizer[] = [
  { id: "org-a", org: "DLSU CSO", person: "Ana Cruz", email: "ana@example.test", status: "active" },
  { id: "org-b", org: "Green Club", person: "Ben Lim", email: "ben@example.test", status: "active" }
];

const base: AdminEvent = {
  id: "", name: "", venue: "", organizerId: "", hashtag: "", capacity: 100,
  date: "2099-01-01", time: "10:00", endDate: "2099-01-01", endTime: "12:00",
  status: "UPCOMING", participants: 0, photoCount: 0, covers: []
};
const events: AdminEvent[] = [
  { ...base, id: "ev-1", name: "Org Week", venue: "Henry Sy Hall", organizerId: "org-a", hashtag: "OrgWeek", shareSlug: "slug-one" },
  { ...base, id: "ev-2", name: "Beach Cleanup", venue: "Manila Bay", organizerId: "org-b", shareSlug: "slug-two" },
  { ...base, id: "ev-3", name: "Tree Planting", venue: "Marikina", organizerId: "org-b", status: "LIVE", shareSlug: "slug-three" }
];

async function openPage(list: AdminEvent[] = events) {
  api.listEvents.mockResolvedValue(list);
  api.listOrganizers.mockResolvedValue(organizers);
  render(<AdminStoreProvider><ManageEventsPage /></AdminStoreProvider>);
  await waitFor(() => expect(screen.queryByText("Loading events...")).not.toBeInTheDocument());
}
const card = (name: string) => screen.getByRole("heading", { name }).closest("article") as HTMLElement;
const search = () => screen.getByRole("searchbox", { name: "Search events" });

beforeEach(() => {
  vi.resetAllMocks();
  session.state = { status: "loading" };
});

describe("25.1 - all events appear as cards", () => {
  it("lists every event of every organizer, each with Edit, Gallery and Share", async () => {
    await openPage();
    for (const e of events) {
      const c = within(card(e.name));
      expect(c.getByRole("link", { name: "Edit" })).toBeInTheDocument();
      expect(c.getByRole("link", { name: "Gallery" })).toBeInTheDocument();
      expect(c.getByRole("button", { name: "Share" })).toBeInTheDocument();
    }
    expect(screen.getAllByRole("article")).toHaveLength(3);
    // Both organizers' events are there, each card names its organizer.
    expect(within(card("Org Week")).getByText(/DLSU CSO/)).toBeInTheDocument();
    expect(within(card("Beach Cleanup")).getByText(/Green Club/)).toBeInTheDocument();
  });

  it("shows each card's venue and status", async () => {
    await openPage();
    expect(within(card("Org Week")).getByText(/Henry Sy Hall/)).toBeInTheDocument();
    expect(within(card("Org Week")).getByText("Upcoming")).toBeInTheDocument();
    expect(within(card("Tree Planting")).getByText(/Live/)).toBeInTheDocument();
  });
});

describe("25.2 - 25.4 - each button opens its own card's event", () => {
  it("25.2 Edit on the second card opens the second event's Edit page", async () => {
    await openPage();
    expect(within(card("Beach Cleanup")).getByRole("link", { name: "Edit" }))
      .toHaveAttribute("href", expect.stringContaining("/admin/events/ev-2/edit"));
    expect(within(card("Org Week")).getByRole("link", { name: "Edit" }))
      .toHaveAttribute("href", expect.stringContaining("/admin/events/ev-1/edit"));
  });

  it("25.3 Gallery on the second card opens the second event's gallery", async () => {
    await openPage();
    expect(within(card("Beach Cleanup")).getByRole("link", { name: "Gallery" }))
      .toHaveAttribute("href", expect.stringContaining("/admin/events/ev-2/gallery"));
  });

  it("25.4 Share on the second card shows that event's link and QR code", async () => {
    const user = userEvent.setup();
    await openPage();
    await user.click(within(card("Beach Cleanup")).getByRole("button", { name: "Share" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: /Share Link/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("img", { name: /^QR code for .*\/e\/slug-two$/ })).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent("slug-one");
  });
});

describe("25.5 - 25.8 - search", () => {
  it("25.5 keeps only the cards that match part of the name", async () => {
    const user = userEvent.setup();
    await openPage();
    await user.type(search(), "beach");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Beach Cleanup" })).toBeInTheDocument();
  });

  it("25.5 also matches the venue, hashtag and organizer", async () => {
    const user = userEvent.setup();
    await openPage();
    await user.type(search(), "Marikina");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await user.clear(search());
    await user.type(search(), "orgweek");
    expect(screen.getByRole("heading", { name: "Org Week" })).toBeInTheDocument();
    await user.clear(search());
    await user.type(search(), "green club");
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("25.6 ignores letter case", async () => {
    const user = userEvent.setup();
    await openPage();
    await user.type(search(), "ORG WEEK");
    const upper = screen.getAllByRole("article").map((a) => a.textContent);
    await user.clear(search());
    await user.type(search(), "org week");
    const lower = screen.getAllByRole("article").map((a) => a.textContent);
    expect(upper).toEqual(lower);
    expect(upper).toHaveLength(1);
  });

  it("25.7 clearing the search shows every card again", async () => {
    const user = userEvent.setup();
    await openPage();
    await user.type(search(), "beach");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await user.clear(search());
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });

  it("25.8 a name that doesn't exist shows a no-match message and no cards", async () => {
    const user = userEvent.setup();
    await openPage();
    await user.type(search(), "zzz-not-an-event");
    expect(screen.getByText("No events match your search.")).toBeInTheDocument();
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });
});

describe("25.9 - no events", () => {
  it("shows the empty-state message and no error", async () => {
    await openPage([]);
    expect(screen.getByText("No current events.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create an event" }))
      .toHaveAttribute("href", expect.stringMatching(/^\/admin\/events\/create/));
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("25.10 - Create event button", () => {
  it("links to the Create Event page", async () => {
    session.state = { status: "ready", user: { id: "a", name: "Admin", email: "a@example.test", role: "admin", mustChangePassword: false } };
    api.listEvents.mockResolvedValue(events);
    api.listOrganizers.mockResolvedValue(organizers);
    render(<AdminLayout><ManageEventsPage /></AdminLayout>);
    expect(screen.getByRole("link", { name: "+ Create event" }))
      .toHaveAttribute("href", expect.stringMatching(/^\/admin\/events\/create/));
  });
});

describe("25.11 - admin only", () => {
  const renderLayout = () =>
    render(<AdminLayout><p>manage events content</p></AdminLayout>);

  beforeEach(() => {
    api.listEvents.mockResolvedValue([]);
    api.listOrganizers.mockResolvedValue([]);
  });

  it("blocks an organizer", () => {
    session.state = { status: "ready", user: { id: "o", name: "EO", email: "eo@example.test", role: "organizer", mustChangePassword: false } };
    renderLayout();
    expect(screen.getByRole("heading", { name: "This page is for admins" })).toBeInTheDocument();
    expect(screen.queryByText("manage events content")).not.toBeInTheDocument();
  });

  it("sends a signed-out visitor to the login page", () => {
    session.state = { status: "signedOut" };
    renderLayout();
    expect(screen.getByRole("link", { name: "Go to login" })).toHaveAttribute("href", "/portal");
    expect(screen.queryByText("manage events content")).not.toBeInTheDocument();
  });

  it("lets an admin in", async () => {
    session.state = { status: "ready", user: { id: "a", name: "Admin", email: "a@example.test", role: "admin", mustChangePassword: false } };
    renderLayout();
    expect(await screen.findByText("manage events content")).toBeInTheDocument();
  });
});
