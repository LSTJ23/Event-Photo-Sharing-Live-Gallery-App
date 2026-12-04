import { describe, expect, it } from "vitest";
import { buildAdminAnalytics, getEventStatus, type EventRecord } from "./adminAnalytics.js";

const NOW = new Date("2026-11-30T12:00:00.000Z");

function record(overrides: Partial<EventRecord> & { id: string }): EventRecord {
  return {
    name: `Event ${overrides.id}`,
    slug: `event-${overrides.id}`,
    startAt: "2026-10-14T10:00:00.000Z",
    endAt: "2026-12-31T10:00:00.000Z",
    archivedAt: null,
    photoCapacity: 200,
    organizer: { id: "org-1", name: "Org 1" },
    participants: 0,
    photos: 0,
    ...overrides
  };
}

describe("getEventStatus", () => {
  const start = "2026-11-30T10:00:00.000Z";
  const end = "2026-11-30T14:00:00.000Z";

  it("is upcoming before the start", () => {
    expect(getEventStatus(start, end, null, new Date("2026-11-30T09:59:59.000Z"))).toBe("upcoming");
  });

  it("is live from the start until the end, including the end", () => {
    expect(getEventStatus(start, end, null, new Date(start))).toBe("live");
    expect(getEventStatus(start, end, null, new Date(end))).toBe("live");
  });

  it("is past after the end", () => {
    expect(getEventStatus(start, end, null, new Date("2026-11-30T14:00:01.000Z"))).toBe("past");
  });

  it("is archived whenever archivedAt is set", () => {
    expect(getEventStatus(start, end, "2026-12-01T00:00:00.000Z", new Date("2026-11-30T11:00:00.000Z"))).toBe(
      "archived"
    );
  });
});

describe("buildAdminAnalytics", () => {
  const events = [
    record({ id: "a", name: "Freshmen Welcome Night", startAt: "2026-08-22T08:00:00.000Z", endAt: "2026-08-22T14:00:00.000Z", participants: 31, photos: 126 }),
    record({ id: "b", name: "DLSU CSO Event", participants: 22, photos: 48 }),
    record({ id: "c", name: "Event 2", startAt: "2026-12-03T02:00:00.000Z", endAt: "2026-12-03T08:00:00.000Z", photoCapacity: 300 })
  ];

  it("totals everything for all events", () => {
    const result = buildAdminAnalytics(events, "all", NOW);

    expect(result.totals).toEqual({ events: 3, participants: 53, photos: 174, photosPerEvent: 58 });
    expect(result.counts).toEqual({ all: 3, live: 1, upcoming: 1, past: 1, archived: 0 });
  });

  it("limits totals and lists to the selected tab but keeps every tab count", () => {
    const result = buildAdminAnalytics(events, "live", NOW);

    expect(result.totals).toEqual({ events: 1, participants: 22, photos: 48, photosPerEvent: 48 });
    expect(result.events.map((event) => event.name)).toEqual(["DLSU CSO Event"]);
    expect(result.counts.all).toBe(3);
  });

  it("ranks the top lists and leaves out events with nothing", () => {
    const result = buildAdminAnalytics(events, "all", NOW);

    expect(result.topByParticipants).toEqual([
      { id: "a", name: "Freshmen Welcome Night", slug: "event-a", participants: 31 },
      { id: "b", name: "DLSU CSO Event", slug: "event-b", participants: 22 }
    ]);
    expect(result.topByPhotos.map((event) => event.photos)).toEqual([126, 48]);
  });

  it("breaks ties by the other number, then by name", () => {
    const tied = [
      record({ id: "x", name: "Beta", participants: 5, photos: 1 }),
      record({ id: "y", name: "Alpha", participants: 5, photos: 9 }),
      record({ id: "z", name: "Aardvark", participants: 5, photos: 9 })
    ];

    const result = buildAdminAnalytics(tied, "all", NOW);

    expect(result.topByParticipants.map((event) => event.name)).toEqual(["Aardvark", "Alpha", "Beta"]);
  });

  it("keeps only the top 10", () => {
    const many = Array.from({ length: 12 }, (_, index) => record({ id: String(index), participants: index + 1 }));

    expect(buildAdminAnalytics(many, "all", NOW).topByParticipants).toHaveLength(10);
  });

  it("lists events newest first with organizer, counts and capacity", () => {
    const result = buildAdminAnalytics(events, "all", NOW);

    expect(result.events.map((event) => event.name)).toEqual(["Event 2", "DLSU CSO Event", "Freshmen Welcome Night"]);
    expect(result.events[0]).toEqual({
      id: "c",
      name: "Event 2",
      slug: "event-c",
      status: "upcoming",
      date: "2026-12-03T02:00:00.000Z",
      endAt: "2026-12-03T08:00:00.000Z",
      organizer: { id: "org-1", name: "Org 1" },
      participants: 0,
      photos: 0,
      photoCapacity: 300
    });
  });

  it("counts archived events in their own tab only", () => {
    const withArchived = [...events, record({ id: "d", archivedAt: "2026-11-01T00:00:00.000Z" })];

    const result = buildAdminAnalytics(withArchived, "all", NOW);

    expect(result.counts).toEqual({ all: 4, live: 1, upcoming: 1, past: 1, archived: 1 });
  });

  it("rounds photos per event to one decimal place", () => {
    const result = buildAdminAnalytics([record({ id: "a", photos: 5 }), record({ id: "b" }), record({ id: "c" })], "all", NOW);

    expect(result.totals.photosPerEvent).toBe(1.7);
  });

  it("gives clean zeros and empty lists when there are no events", () => {
    const result = buildAdminAnalytics([], "all", NOW);

    expect(result.totals).toEqual({ events: 0, participants: 0, photos: 0, photosPerEvent: 0 });
    expect(result.counts).toEqual({ all: 0, live: 0, upcoming: 0, past: 0, archived: 0 });
    expect(result.topByParticipants).toEqual([]);
    expect(result.topByPhotos).toEqual([]);
    expect(result.events).toEqual([]);
  });

  it("gives clean zeros for a tab with no events", () => {
    const result = buildAdminAnalytics(events, "archived", NOW);

    expect(result.totals.photosPerEvent).toBe(0);
    expect(Number.isNaN(result.totals.photosPerEvent)).toBe(false);
  });
});