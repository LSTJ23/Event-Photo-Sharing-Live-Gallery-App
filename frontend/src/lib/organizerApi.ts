import { request, type EventRow } from "./adminApi";
import { shade, type EventStatus, type OrganizerEvent } from "./organizerData";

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

export async function deleteOrganizerEvent(slug: string): Promise<void> {
  await request<void>(`/api/organizer/events/${encodeURIComponent(slug)}`, { method: "DELETE" });
}

export async function setOrganizerEventArchived(slug: string, archived: boolean): Promise<OrganizerEvent> {
  return toOrganizerEvent(await request<EventRow>(`/api/organizer/events/${encodeURIComponent(slug)}/archive`, {
    method: "PATCH", body: JSON.stringify({ archived })
  }));
}
