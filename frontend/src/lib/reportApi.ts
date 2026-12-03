import { request } from "./adminApi";
import type { AdminReport } from "./adminData";
import { shade, type PhotoReport, type ReportState } from "./organizerData";
import { REPORT_REASON_CODES, reasonLabel, type ReportReason } from "./reportReasons";
import { mainReason, type SampleReportEntry } from "./sampleReports";

export type ReportStatus = "pending" | "dismissed" | "resolved";

export interface ReportRow {
  id: string;
  event_id: string;
  share_slug: string;
  event_name: string;
  photo_id: string;
  status: ReportStatus;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by_role: "admin" | "organizer" | null;
  shared_by: string;
  entries: { reason: string; description: string | null; created_at: string }[];
}

export function timeAgo(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const minutes = Math.floor((now - then) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  if (hours < 48) return "Yesterday";
  return new Date(then).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function entries(row: ReportRow, now: number): SampleReportEntry[] {
  return row.entries.map((e) => ({
    by: "Anonymous",
    reason: reasonLabel(e.reason),
    ...(e.description ? { details: e.description } : {}),
    time: timeAgo(e.created_at, now)
  }));
}

const shadeFor = (id: string) => shade([...id].reduce((n, c) => n + c.charCodeAt(0), 0));

const organizerStates: Record<ReportStatus, ReportState> = { pending: "open", dismissed: "kept", resolved: "deleted" };
const adminStates: Record<ReportStatus, AdminReport["state"]> = { pending: "waiting", dismissed: "kept", resolved: "removed" };

// organizer dashboard uses the share slug as the event id
export function toPhotoReport(row: ReportRow, now = Date.now()): PhotoReport {
  const list = entries(row, now);
  return {
    id: row.id,
    eventId: row.share_slug,
    galleryPhotoId: row.photo_id,
    reason: mainReason(list),
    entries: list,
    time: timeAgo(row.created_at, now),
    sharedBy: row.shared_by,
    shade: shadeFor(row.photo_id),
    unread: row.status === "pending",
    state: organizerStates[row.status]
  };
}

// admin dashboard uses the event uuid
export function toAdminReport(row: ReportRow, now = Date.now()): AdminReport {
  const list = entries(row, now);
  const byAdmin = row.reviewed_by_role === "admin";
  return {
    id: row.id,
    eventId: row.event_id,
    photoId: row.photo_id,
    reason: mainReason(list),
    count: list.length,
    time: timeAgo(row.created_at, now),
    sharedBy: row.shared_by,
    entries: list,
    ...(row.reviewed_at ? { decidedAt: timeAgo(row.reviewed_at, now) } : {}),
    state: adminStates[row.status],
    ...(byAdmin && row.status === "resolved" ? { removedByAdmin: true } : {}),
    ...(byAdmin && row.status === "dismissed" ? { decidedByAdmin: true } : {}),
    shade: shadeFor(row.photo_id)
  };
}

export async function submitPhotoReport(
  eventSlug: string,
  photoId: string,
  report: { reason: string; details?: string }
): Promise<void> {
  const reason = REPORT_REASON_CODES[report.reason as ReportReason];
  if (!reason) throw new Error("Choose a reason.");
  await request<{ id: string }>(
    `/api/events/${encodeURIComponent(eventSlug)}/photos/${encodeURIComponent(photoId)}/reports`,
    { method: "POST", body: JSON.stringify({ reason, description: report.details?.trim() || null }) }
  );
}

export type ReportScope = "organizer" | "admin";

export async function listReports(scope: ReportScope): Promise<ReportRow[]> {
  return request<ReportRow[]>(`/api/${scope}/reports`);
}

// dismissed = kept, resolved = deleted, pending = reopened
export async function reviewReport(scope: ReportScope, reportId: string, status: ReportStatus): Promise<void> {
  await request(`/api/${scope}/reports/${encodeURIComponent(reportId)}`, {
    method: "PATCH",
    body: JSON.stringify({ status })
  });
}
