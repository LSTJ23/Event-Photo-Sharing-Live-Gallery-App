import { describe, expect, it } from "vitest";
import { buildAnalytics, fillHourlyBuckets } from "./analytics.js";

const event = {
  id: "e1",
  name: "DLSU CSO Event",
  slug: "dlsu-cso-event",
  startAt: "2026-10-14T10:00:00.000Z",
  endAt: "2026-10-14T16:00:00.000Z",
  photoCapacity: 200
};

describe("fillHourlyBuckets", () => {
  it("returns an empty list when there are no photos", () => {
    expect(fillHourlyBuckets([])).toEqual([]);
  });

  it("fills quiet hours between the first and last photo with 0", () => {
    const buckets = fillHourlyBuckets([
      { hour: "2026-10-14T10:00:00+00:00", photo_count: 3 },
      { hour: "2026-10-14T13:00:00+00:00", photo_count: 14 }
    ]);

    expect(buckets).toEqual([
      { hour: "2026-10-14T10:00:00.000Z", count: 3 },
      { hour: "2026-10-14T11:00:00.000Z", count: 0 },
      { hour: "2026-10-14T12:00:00.000Z", count: 0 },
      { hour: "2026-10-14T13:00:00.000Z", count: 14 }
    ]);
  });

  it("sorts the rows and adds up rows that fall in the same hour", () => {
    const buckets = fillHourlyBuckets([
      { hour: "2026-10-14T11:45:00Z", photo_count: "2" },
      { hour: "2026-10-14T10:00:00Z", photo_count: 1 },
      { hour: "2026-10-14T11:05:00Z", photo_count: 4 }
    ]);

    expect(buckets).toEqual([
      { hour: "2026-10-14T10:00:00.000Z", count: 1 },
      { hour: "2026-10-14T11:00:00.000Z", count: 6 }
    ]);
  });

  it("ignores rows with an invalid hour or count", () => {
    const buckets = fillHourlyBuckets([
      { hour: "not a date", photo_count: 5 },
      { hour: "2026-10-14T10:00:00Z", photo_count: "x" },
      { hour: "2026-10-14T12:00:00Z", photo_count: 2 }
    ]);

    expect(buckets).toEqual([{ hour: "2026-10-14T12:00:00.000Z", count: 2 }]);
  });
});

describe("buildAnalytics", () => {
  it("computes totals, the average and the photo limit", () => {
    const result = buildAnalytics({ event, photoCount: 48, participantCount: 22, hourly: [] });

    expect(result).toMatchObject({
      totalPhotos: 48,
      totalParticipants: 22,
      averagePhotosPerParticipant: 2.2,
      photoLimit: { used: 48, capacity: 200, percentUsed: 24 }
    });
    expect(result.event).toEqual({
      id: "e1",
      name: "DLSU CSO Event",
      slug: "dlsu-cso-event",
      startAt: event.startAt,
      endAt: event.endAt
    });
  });

  it("gives clean zeros and an empty chart for an event with no photos", () => {
    const result = buildAnalytics({ event, photoCount: 0, participantCount: 0, hourly: [] });

    expect(result.totalPhotos).toBe(0);
    expect(result.totalParticipants).toBe(0);
    expect(result.averagePhotosPerParticipant).toBe(0);
    expect(result.photosPerHour).toEqual([]);
    expect(result.photoLimit.percentUsed).toBe(0);
  });

  it("gives an average of 0 instead of NaN when nobody joined", () => {
    const result = buildAnalytics({ event, photoCount: 5, participantCount: 0, hourly: [] });

    expect(result.averagePhotosPerParticipant).toBe(0);
    expect(Number.isNaN(result.averagePhotosPerParticipant)).toBe(false);
  });

  it("rounds the average to one decimal place", () => {
    const result = buildAnalytics({ event, photoCount: 10, participantCount: 3, hourly: [] });

    expect(result.averagePhotosPerParticipant).toBe(3.3);
  });

  it("reports a full event as 100%", () => {
    const result = buildAnalytics({ event, photoCount: 200, participantCount: 10, hourly: [] });

    expect(result.photoLimit.percentUsed).toBe(100);
  });
});