export type EventStatus = "live" | "upcoming" | "past" | "archived";
export type StatusFilter = "all" | EventStatus;

export const STATUS_FILTERS: readonly StatusFilter[] = ["all", "live", "upcoming", "past", "archived"];

const TOP_LIST_SIZE = 10;

export interface EventRecord {
  id: string;
  name: string;
  slug: string;
  startAt: string;
  endAt: string;
  archivedAt: string | null;
  photoCapacity: number;
  organizer: { id: string; name: string };
  participants: number;
  photos: number;
}

// Archived wins. Otherwise it's decided by the clock:
// upcoming before the start, live until the end (included), past after.
export function getEventStatus(startAt: string, endAt: string, archivedAt: string | null, now: Date): EventStatus {
  if (archivedAt) return "archived";
  if (now.getTime() < Date.parse(startAt)) return "upcoming";
  if (now.getTime() <= Date.parse(endAt)) return "live";
  return "past";
}

const round1 = (value: number) => Math.round(value * 10) / 10;

export function buildAdminAnalytics(events: EventRecord[], filter: StatusFilter, now: Date = new Date()) {
  const all = events.map((event) => ({ ...event, status: getEventStatus(event.startAt, event.endAt, event.archivedAt, now) }));

  // Tab counts always cover every event, whichever tab is selected.
  const counts = {
    all: all.length,
    live: all.filter((event) => event.status === "live").length,
    upcoming: all.filter((event) => event.status === "upcoming").length,
    past: all.filter((event) => event.status === "past").length,
    archived: all.filter((event) => event.status === "archived").length
  };

  const selected = filter === "all" ? all : all.filter((event) => event.status === filter);
  const participants = selected.reduce((sum, event) => sum + event.participants, 0);
  const photos = selected.reduce((sum, event) => sum + event.photos, 0);

  // Events with nothing to show are left out of the top lists.
  const top = (by: "participants" | "photos", other: "participants" | "photos") =>
    selected
      .filter((event) => event[by] > 0)
      .sort((a, b) => b[by] - a[by] || b[other] - a[other] || a.name.localeCompare(b.name))
      .slice(0, TOP_LIST_SIZE);

  return {
    filter,
    counts,
    totals: {
      events: selected.length,
      participants,
      photos,
      // 0 (not NaN) when there are no events. One decimal place.
      photosPerEvent: selected.length > 0 ? round1(photos / selected.length) : 0
    },
    topByParticipants: top("participants", "photos").map((event) => ({
      id: event.id, name: event.name, slug: event.slug, participants: event.participants
    })),
    topByPhotos: top("photos", "participants").map((event) => ({
      id: event.id, name: event.name, slug: event.slug, photos: event.photos
    })),
    // Newest first, like the "Per Event" table.
    events: [...selected]
      .sort((a, b) => Date.parse(b.startAt) - Date.parse(a.startAt))
      .map((event) => ({
        id: event.id,
        name: event.name,
        slug: event.slug,
        status: event.status,
        date: event.startAt,
        endAt: event.endAt,
        organizer: event.organizer,
        participants: event.participants,
        photos: event.photos,
        photoCapacity: event.photoCapacity
      }))
  };
}