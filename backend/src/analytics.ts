const HOUR_MS = 60 * 60 * 1000;

export interface HourlyRow {
  hour: string; // any timestamp inside the hour, e.g. "2026-10-14T10:00:00+00:00"
  photo_count: number | string;
}

export interface HourBucket {
  hour: string; // ISO timestamp at the start of the hour (UTC)
  count: number;
}

export interface AnalyticsInput {
  event: { id: string; name: string; slug: string; startAt: string; endAt: string; photoCapacity: number };
  photoCount: number;
  participantCount: number;
  hourly: HourlyRow[];
}

// One bucket per hour from the first photo to the last, with 0 for quiet hours,
// so the chart has no gaps. No photos at all gives an empty list.
export function fillHourlyBuckets(rows: HourlyRow[]): HourBucket[] {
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
  return buckets;
}

export function buildAnalytics({ event, photoCount, participantCount, hourly }: AnalyticsInput) {
  return {
    event: { id: event.id, name: event.name, slug: event.slug, startAt: event.startAt, endAt: event.endAt },
    totalPhotos: photoCount,
    totalParticipants: participantCount,
    // 0 (not NaN) when nobody has joined yet. One decimal place, e.g. 2.2.
    averagePhotosPerParticipant:
      participantCount > 0 ? Math.round((photoCount / participantCount) * 10) / 10 : 0,
    photosPerHour: fillHourlyBuckets(hourly),
    photoLimit: {
      used: photoCount,
      capacity: event.photoCapacity,
      percentUsed: event.photoCapacity > 0 ? Math.round((photoCount / event.photoCapacity) * 100) : 0
    }
  };
}