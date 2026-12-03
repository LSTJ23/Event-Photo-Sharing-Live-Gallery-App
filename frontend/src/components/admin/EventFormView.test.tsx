// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventForm, Organizer } from "@/lib/adminData";

const api = vi.hoisted(() => ({
  listEvents: vi.fn(), listOrganizers: vi.fn(), createEvent: vi.fn(),
  updateEvent: vi.fn(), deleteEvent: vi.fn(), setEventArchived: vi.fn()
}));
vi.mock("@/lib/adminApi", () => api);
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>
}));

import { AdminStoreProvider } from "./AdminStore";
import { EventFormView } from "./EventFormView";

const organizer: Organizer = { id: "org-1", org: "DLSU CSO", person: "Ana Cruz", email: "ana@example.test", status: "active" };

const filled: EventForm = {
  name: "Org Week", venue: "Henry Sy Hall", organizerId: "org-1", hashtag: "", capacity: "300",
  date: "2027-01-01", time: "10:00", endDate: "2027-01-01", endTime: "11:00"
};

async function renderForm(initial: EventForm, onSubmit = vi.fn().mockResolvedValue(undefined)) {
  render(
    <AdminStoreProvider>
      <EventFormView initial={initial} submitLabel="Create event" cancelHref="/admin/events" onSubmit={onSubmit} />
    </AdminStoreProvider>
  );
  // Wait for the organizer list to load; the Save button is disabled until then.
  await waitFor(() => expect(screen.getByRole("button", { name: "Create event" })).toBeEnabled());
  return onSubmit;
}

const save = (user = userEvent.setup()) => user.click(screen.getByRole("button", { name: "Create event" }));

beforeEach(() => {
  vi.resetAllMocks();
  api.listEvents.mockResolvedValue([]);
  api.listOrganizers.mockResolvedValue([organizer]);
});

describe("24.1 - admin creates an event with valid details", () => {
  it("submits what was entered", async () => {
    const onSubmit = await renderForm(filled);
    await save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit).toHaveBeenCalledWith(filled);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("allows an event without a venue", async () => {
    const form = { ...filled, venue: "" };
    const onSubmit = await renderForm(form);
    expect(screen.getByLabelText(/Event venue/)).not.toBeRequired();
    await save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(form));
    expect(screen.queryByText("Enter the venue.")).not.toBeInTheDocument();
  });
});

describe("24.2 - 24.5 - required fields", () => {
  it.each([
    ["name", "Enter the event name."],
    ["organizerId", "Choose who will organize this event."],
    ["date", "Pick the start date."],
    ["time", "Pick a start time."]
  ] as const)("a blank %s shows %j and nothing is sent", async (field, message) => {
    const onSubmit = await renderForm({ ...filled, [field]: "" });
    await save();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("24.6 - all required fields blank", () => {
  it("shows a message for every required field and sends no request", async () => {
    const empty: EventForm = { name: "", venue: "", organizerId: "", hashtag: "", capacity: "", date: "", time: "", endDate: "", endTime: "" };
    const onSubmit = await renderForm(empty);
    await save();
    expect(await screen.findByText("Enter the event name.")).toBeInTheDocument();
    expect(screen.queryByText("Enter the venue.")).not.toBeInTheDocument();
    expect(screen.getByText("Choose who will organize this event.")).toBeInTheDocument();
    expect(screen.getByText("Enter a whole number of photos.")).toBeInTheDocument();
    // The date and time messages share one line; the first problem is shown.
    expect(screen.getByText("Pick the start date.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("24.9 - invalid photo capacity", () => {
  it.each(["0", "-15", "1.5"])("rejects %j and nothing is sent", async (capacity) => {
    const onSubmit = await renderForm({ ...filled, capacity });
    await save();
    expect(await screen.findByText("Enter a whole number of photos.")).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: /Photo capacity/ })).toHaveAttribute("aria-invalid", "true");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("rejects a cleared capacity box (a letter can't be typed into a number input)", async () => {
    const user = userEvent.setup();
    const onSubmit = await renderForm(filled);
    const box = screen.getByRole("spinbutton", { name: /Photo capacity/ });
    await user.clear(box);
    await user.type(box, "a");
    expect(box).toHaveValue(null);
    await save(user);
    expect(await screen.findByText("Enter a whole number of photos.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("clears the message once a valid capacity is typed", async () => {
    const user = userEvent.setup();
    const onSubmit = await renderForm({ ...filled, capacity: "0" });
    await save(user);
    await screen.findByText("Enter a whole number of photos.");
    const box = screen.getByRole("spinbutton", { name: /Photo capacity/ });
    await user.clear(box);
    await user.type(box, "3");
    expect(screen.queryByText("Enter a whole number of photos.")).not.toBeInTheDocument();
    await save(user);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ ...filled, capacity: "3" }));
  });
});

describe("24.18 - a failed save shows an error", () => {
  it("shows the error, keeps what was typed and lets the admin try again", async () => {
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error("Event service is temporarily unavailable."));
    await renderForm(filled, onSubmit);
    await save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Event service is temporarily unavailable.");
    expect(screen.getByLabelText(/Event name/)).toHaveValue("Org Week");
    expect(screen.getByLabelText(/Event venue/)).toHaveValue("Henry Sy Hall");
    expect(screen.getByRole("spinbutton", { name: /Photo capacity/ })).toHaveValue(300);
    expect(screen.getByRole("button", { name: "Create event" })).toBeEnabled();

    onSubmit.mockResolvedValueOnce(undefined);
    await save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("shows a fallback message when the error has no text", async () => {
    await renderForm(filled, vi.fn().mockRejectedValue("boom"));
    await save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save event.");
  });
});
