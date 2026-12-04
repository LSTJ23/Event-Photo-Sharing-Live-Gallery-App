import { request, type EventRow } from "./adminApi";
import { shade, type EventStatus, type OrganizerEvent } from "./organizerData";

interface HourlyRow {
  hour: string;
  photo_count: number | string;
}

interface HourBucket {
  hour: string; // ISO timestamp at the start of the hour (UTC)
  count: number;
}

const HOUR_MS = 60 * 60 * 1000;

// Convert hourly rows to hour buckets, filling gaps with 0
function fillHourlyBuckets(rows: HourlyRow[]): [string, number][] {
  const counts = new Map<number, number>();

  for (const row of rows) {
    const time = Date.parse(row.hour);
    const count = Number(row.photo_count);
    if (Number.isNaN(time) || !Number.isFinite(count)) continue;

    const start = time - (time % HOUR_MS);
    counts.set(start, (counts.get(start) ?? 0) + count);
  }

  if (counts.size === 0) return [];

  const starts = [...counts.keys()];
  const first = Math.min(...starts);
  const last = Math.max(...starts);
  const buckets: HourBucket[] = [];

  for (let start = first; start <= last; start += HOUR_MS) {
    buckets.push({ hour: new Date(start).toISOString(), count: counts.get(start) ?? 0 });
  }

  // Format as [label, count] where label is local time
  return buckets.map(({ hour, count }) => {
    const time = new Date(hour);
    const label = time.toLocaleTimeString("en-US", { hour: "numeric", hour12: true });
    return [label, count];
  });
}

// The organizer's event id is the event's random share link id, so the Gallery,
// Analytics and QR pages all use the same unguessable value as the public link.
function toOrganizerEvent(row: EventRow): OrganizerEvent {
  const now = Date.now();
  const status: EventStatus = now < Date.parse(row.start_at) ? "UPCOMING" : now <= Date.parse(row.end_at) ? "LIVE" : "ENDED";
  return {
    id: row.share_slug,
    name: row.name,
    when: new Date(row.start_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    venue: row.location,
    status,
    participants: row.participant_count,
    capacity: row.photo_capacity,
    photos: Array.from({ length: row.photo_count }, (_, i) => ({ id: i, shade: shade(i) })),
    hours: [],
    archived: !!row.archived_at
  };
}

export async function listOrganizerEvents(): Promise<OrganizerEvent[]> {
  return (await request<EventRow[]>("/api/organizer/events")).map(toOrganizerEvent);
}

export async function getOrganizerEventAnalytics(slug: string): Promise<[string, number][]> {
  const response = await request<{ photosPerHour: HourBucket[] }>(`/api/organizer/events/${encodeURIComponent(slug)}/analytics`);
  return response.photosPerHour.map(({ hour, count }) => {
    const time = new Date(hour);
    const label = time.toLocaleTimeString("en-US", { hour: "numeric", hour12: true });
    return [label, count];
  });
}

export async function deleteOrganizerEvent(slug: string): Promise<void> {
  await request<void>(`/api/organizer/events/${encodeURIComponent(slug)}`, { method: "DELETE" });
}

export async function setOrganizerEventArchived(slug: string, archived: boolean): Promise<OrganizerEvent> {
  return toOrganizerEvent(await request<EventRow>(`/api/organizer/events/${encodeURIComponent(slug)}/archive`, {
    method: "PATCH", body: JSON.stringify({ archived })
  }));
}
