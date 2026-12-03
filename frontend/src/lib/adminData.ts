// Sample data and rules for the admin dashboard, until the backend exists.
//
// Admins create events and assign an event organizer (EO) to each one while
// creating it. Admins also create organizer accounts: the server makes a
// temporary password, shown to the admin once, which the admin sends to the
// organizer; the organizer must change it the first time they log in.
// Admins and organizers can both hide, keep or delete reported photos.
//
// Event ids match the organizer and participant mock data, so the admin's
// Gallery and QR buttons open the same event pages.
import { mainReason, sampleReports } from "./sampleReports";
import { initialEvents, shade } from "./organizerData";

export type AdminEventStatus = "LIVE" | "UPCOMING" | "ENDED";

export interface AdminEvent {
  id: string;
  name: string;
  venue: string;
  organizerId: string;
  /** Without the leading #. */
  hashtag: string;
  /** Most photos the gallery takes. */
  capacity: number;
  /** Start date, yyyy-mm-dd */
  date: string;
  /** Start time, HH:MM, 24-hour */
  time: string;
  /** End date, yyyy-mm-dd (the same as the start for one-day events) */
  endDate: string;
  /** End time, HH:MM, 24-hour */
  endTime: string;
  status: AdminEventStatus;
  /** People who joined the event (scanned the QR code or opened the link). */
  participants: number;
  photoCount: number;
  /** A few placeholder greys for the event card, until real photos exist. */
  covers: string[];
  /** Archived past events are tucked away under Manage Events → Archived. */
  archived?: boolean;
  /** Public link identifier for persisted events. */
  shareSlug?: string;
  shareLinkActive?: boolean;
}

/** invited: account made, but the organizer is still on their temporary password. */
export type OrganizerStatus = "active" | "invited";

export interface Organizer {
  id: string;
  /** Organization name, e.g. "DLSU CSO". */
  org: string;
  person: string;
  email: string;
  status: OrganizerStatus;
}

export interface ReportEntry {
  /** always "Anonymous" */
  by: string;
  reason: string;
  /** optional, required for Other */
  details?: string;
  time: string;
}

export interface AdminReport {
  id: string;
  eventId: string;
  /** The reported photo (matches the photo ids the API returns). */
  photoId?: string;
  /** The most common reason. */
  reason: string;
  /** How many people reported the photo. */
  count: number;
  /** When it was first reported. */
  time: string;
  /** Who shared the photo. */
  sharedBy: string;
  /** Each report: who, why and when (newest first). */
  entries: ReportEntry[];
  /** When the organizer kept or removed it. */
  decidedAt?: string;
  /** "waiting": the organizer hasn't kept or removed it yet. */
  state: "waiting" | "kept" | "removed";
  /** An admin deleted the photo (rather than the organizer). */
  removedByAdmin?: boolean;
  /** An admin kept the photo (rather than the organizer). */
  decidedByAdmin?: boolean;
  shade: string;
}

const [dlsu, event2] = initialEvents;

export const initialAdminEvents: AdminEvent[] = [
  {
    id: dlsu.id,
    name: dlsu.name,
    venue: dlsu.venue,
    organizerId: "org-1",
    hashtag: "DLSUCSO",
    capacity: dlsu.capacity,
    date: "2026-10-14",
    time: "18:00",
    endDate: "2026-10-14",
    endTime: "23:00",
    status: "LIVE",
    participants: dlsu.participants,
    photoCount: dlsu.photos.length,
    covers: dlsu.photos.slice(0, 4).map((p) => p.shade)
  },
  {
    id: event2.id,
    name: event2.name,
    venue: event2.venue,
    organizerId: "org-2",
    hashtag: "",
    capacity: event2.capacity,
    date: "2026-12-03",
    time: "",
    endDate: "2026-12-03",
    endTime: "",
    status: "UPCOMING",
    participants: 0,
    photoCount: 0,
    covers: []
  },
  {
    id: "freshmen-welcome-night",
    name: "Freshmen Welcome Night",
    venue: "Teresa Yuchengco Auditorium",
    organizerId: "org-1",
    hashtag: "WelcomeNight",
    capacity: 300,
    date: "2026-08-22",
    time: "17:00",
    endDate: "2026-08-23",
    endTime: "01:00",
    status: "ENDED",
    participants: 31,
    photoCount: 126,
    covers: [shade(3), shade(11), shade(19), shade(27)]
  }
];

/** Past events are the ones that have ended; the rest (live and upcoming) are current. */
export const isPast = (event: AdminEvent) => event.status === "ENDED";

export type EventTab = "current" | "past" | "archived";

/** Which Manage Events tab an event belongs on. */
export const eventTab = (event: AdminEvent): EventTab => (!isPast(event) ? "current" : event.archived ? "archived" : "past");

/** Groups for the Analytics filter: what's happening now, coming up, over, or put away. */
export type EventGroup = "live" | "upcoming" | "past" | "archived";

export function eventGroup(event: AdminEvent): EventGroup {
  const tab = eventTab(event);
  if (tab !== "current") return tab;
  return event.status === "LIVE" ? "live" : "upcoming";
}

/** Totals for a set of events (the Analytics stat cards). */
export function summarize(events: AdminEvent[]) {
  const participants = events.reduce((n, e) => n + e.participants, 0);
  const photos = events.reduce((n, e) => n + e.photoCount, 0);
  return {
    events: events.length,
    participants,
    photos,
    /** Pictures per event, rounded to one decimal (0 when there are no events). */
    photosPerEvent: events.length ? Math.round((photos / events.length) * 10) / 10 : 0
  };
}

export const initialOrganizers: Organizer[] = [
  { id: "org-1", org: "Org 1", person: "Person 1", email: "person1@org1.example", status: "active" },
  { id: "org-2", org: "Org 2", person: "Person 2", email: "person2@org2.example", status: "active" },
  { id: "org-3", org: "Org 3", person: "Person 3", email: "person3@org3.example", status: "invited" }
];

export const initialAdminReports: AdminReport[] = sampleReports.map((r, i) => ({
  id: String(i + 1),
  eventId: r.eventId,
  photoId: r.photoId,
  reason: mainReason(r.entries),
  count: r.entries.length,
  time: r.time,
  state: r.state,
  shade: shade(r.shadeIndex),
  sharedBy: r.sharedBy,
  entries: r.entries,
  decidedAt: r.decidedAt
}));

export function getStats(events: AdminEvent[], organizers: Organizer[]) {
  return {
    totalEvents: events.length,
    activeEvents: events.filter((e) => e.status === "LIVE").length,
    activeUsers: organizers.filter((o) => o.status === "active").length
  };
}

/** Events with the most participants or photos first; events with none are left out. */
export function topEvents(events: AdminEvent[], by: "participants" | "photoCount", limit = 5): AdminEvent[] {
  return events
    .filter((e) => e[by] > 0)
    .sort((a, b) => b[by] - a[by] || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export interface TopOrganizer {
  organizer: Organizer;
  events: number;
  photos: number;
}

/** Organizers with the most photos across their events first (then most events). Leaves out those with no events. */
export function topOrganizers(events: AdminEvent[], organizers: Organizer[]): TopOrganizer[] {
  return organizers
    .map((organizer) => {
      const theirs = events.filter((e) => e.organizerId === organizer.id);
      return { organizer, events: theirs.length, photos: theirs.reduce((n, e) => n + e.photoCount, 0) };
    })
    .filter((t) => t.events > 0)
    .sort((a, b) => b.photos - a.photos || b.events - a.events);
}

/** "6:00 PM" from "18:00". */
export function formatClock(time: string): string {
  const [h, min] = time.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(min).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "Oct 14, 2026" from "2026-10-14". */
export function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/**
 * When an event runs, from its start and end:
 * one day: "Oct 14, 2026 · 6:00 PM – 11:00 PM";
 * several days: "Aug 22, 2026, 5:00 PM – Aug 23, 2026, 1:00 AM".
 */
export function formatWhen(date: string, time: string, endDate = "", endTime = ""): string {
  if (!date) return "Date not set";
  const sameDay = !endDate || endDate === date;
  if (sameDay) {
    if (!time) return formatDay(date);
    return `${formatDay(date)} · ${formatClock(time)}${endTime ? ` – ${formatClock(endTime)}` : ""}`;
  }
  const start = time ? `${formatDay(date)}, ${formatClock(time)}` : formatDay(date);
  const end = endTime ? `${formatDay(endDate)}, ${formatClock(endTime)}` : formatDay(endDate);
  return `${start} – ${end}`;
}

/** Case-insensitive search across the given fields. */
export function matches(query: string, ...fields: (string | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  return !q || fields.some((f) => f?.toLowerCase().includes(q));
}

export interface EventForm {
  name: string;
  venue: string;
  organizerId: string;
  hashtag: string;
  capacity: string;
  date: string;
  time: string;
  endDate: string;
  endTime: string;
}

export type FormErrors<T> = Partial<Record<keyof T, string>>;

/** Problems with an event form, by field. Empty when it can be saved. */
export function eventFormErrors(form: EventForm, minCapacity = 1, isCreating = true): FormErrors<EventForm> {
  const errors: FormErrors<EventForm> = {};
  if (!form.name.trim()) errors.name = "Enter the event name.";
  if (!form.venue.trim()) errors.venue = "Enter the venue.";
  if (!form.organizerId) errors.organizerId = "Choose who will organize this event.";
  if (form.hashtag.trim().replace(/^#/, "") && !/^#?[A-Za-z0-9_]+$/.test(form.hashtag.trim()))
    errors.hashtag = "Use letters, numbers and underscores only.";
  const capacity = Number(form.capacity);
  if (!form.capacity.trim() || !Number.isInteger(capacity) || capacity < 1) errors.capacity = "Enter a whole number of photos.";
  else if (capacity < minCapacity) errors.capacity = `Can't be lower than the ${minCapacity} photos already shared.`;
  if (!form.date) errors.date = "Pick the start date.";
  if (!form.time) errors.time = "Pick a start time.";
  if (!form.endDate) errors.endDate = "Pick the end date.";
  if (!form.endTime) errors.endTime = "Pick an end time.";
  if (form.date && form.time && form.endDate && form.endTime && `${form.endDate}T${form.endTime}` <= `${form.date}T${form.time}`)
    errors.endTime = "The event must end after it starts.";
  if (isCreating && form.date && form.time) {
    const startDateTime = new Date(`${form.date}T${form.time}:00`);
    const now = new Date();
    if (startDateTime < now) errors.date = "Event cannot start in the past.";
  }
  return errors;
}

export interface UserForm {
  org: string;
  person: string;
  email: string;
}

/** Problems with an organizer form, by field. Empty when it can be saved. */
export function userFormErrors(form: UserForm, organizers: Organizer[], editingId?: string): FormErrors<UserForm> {
  const errors: FormErrors<UserForm> = {};
  if (!form.org.trim()) errors.org = "Enter the organization's name.";
  if (!form.person.trim()) errors.person = "Enter the contact person's name.";
  const email = form.email.trim().toLowerCase();
  if (!email) errors.email = "Enter their email.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email address.";
  else if (organizers.some((o) => o.id !== editingId && o.email.toLowerCase() === email))
    errors.email = "There's already an account with this email.";
  return errors;
}

export type AttentionKind = "reports" | "nearlyFull" | "noTime" | "invite";

export interface AttentionItem {
  kind: AttentionKind;
  /** The event or organizer it's about. */
  id: string;
  title: string;
  detail: string;
}

/** A gallery this full (percent) gets flagged on the home page. */
export const NEARLY_FULL = 80;

/**
 * What the admin should look at first: reported photos an organizer hasn't
 * dealt with yet, galleries nearly full, upcoming events with no start time,
 * and organizers who haven't logged in and changed their temporary password.
 */
export function needsAttention(events: AdminEvent[], organizers: Organizer[], reports: AdminReport[]): AttentionItem[] {
  const items: AttentionItem[] = [];
  const orgName = (id: string) => organizers.find((o) => o.id === id)?.org ?? "the organizer";
  for (const e of events) {
    const waiting = reports.filter((r) => r.eventId === e.id && r.state === "waiting");
    if (waiting.length > 0)
      items.push({
        kind: "reports",
        id: e.id,
        title: `${waiting.length} reported photo${waiting.length === 1 ? "" : "s"} in ${e.name} waiting for ${orgName(e.organizerId)}`,
        detail: "Review them in Report Logs, or remind the organizer."
      });
  }
  for (const e of events) {
    const pct = e.capacity > 0 ? Math.round((e.photoCount / e.capacity) * 100) : 100;
    if (e.status === "LIVE" && pct >= NEARLY_FULL)
      items.push({
        kind: "nearlyFull",
        id: e.id,
        title: `${e.name} is ${pct}% full`,
        detail: `${e.photoCount} of ${e.capacity} photos. Uploads stop at the limit.`
      });
  }
  for (const e of events) {
    if (e.status === "UPCOMING" && (!e.time || !e.endTime))
      items.push({
        kind: "noTime",
        id: e.id,
        title: `${e.name} has no ${!e.time ? "start" : "end"} time`,
        detail: [formatWhen(e.date, ""), e.venue].filter(Boolean).join(" · ")
      });
  }
  for (const o of organizers) {
    if (o.status === "invited")
      items.push({ kind: "invite", id: o.id, title: `${o.org} hasn't logged in yet`, detail: `Still on their temporary password · ${o.email}` });
  }
  return items;
}

/** Reports about one photo, newest decision last (for the admin gallery's flags). */
export function reportsForPhoto(reports: AdminReport[], photoId: string): AdminReport[] {
  return reports.filter((r) => r.photoId === photoId);
}

/** How many people reported the photo and are still waiting on the organizer. */
export function openReportCount(reports: AdminReport[], photoId: string): number {
  return reportsForPhoto(reports, photoId)
    .filter((r) => r.state === "waiting")
    .reduce((n, r) => n + r.count, 0);
}

/** Numbers for Report Logs: reported photos by what the organizer decided, and reports in total. */
export function reportStats(reports: AdminReport[]) {
  return {
    waiting: reports.filter((r) => r.state === "waiting").length,
    kept: reports.filter((r) => r.state === "kept").length,
    removed: reports.filter((r) => r.state === "removed").length,
    /** Every report (one photo can be reported by several people). */
    totalReports: reports.reduce((n, r) => n + r.count, 0)
  };
}
