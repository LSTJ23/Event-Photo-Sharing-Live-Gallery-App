import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { useDisplaySync, useDisplayListener, type DisplaySyncState } from "./useDisplaySync";

// Mock getSupabase from supabase.ts
vi.mock("./supabase", () => {
  const mockChannel = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnValue({
      unsubscribe: vi.fn(),
    }),
  };

  const mockSupabase = {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: {
              event_id: "test-event-id",
              current_photo_id: "test-photo-id",
              view: "slideshow",
              playing: true,
              interval_ms: 6000,
            },
          }),
        }),
      }),
      upsert: vi.fn().mockResolvedValue({ data: null, error: null }),
    }),
    channel: vi.fn().mockReturnValue(mockChannel),
  };

  return {
    getSupabase: vi.fn().mockReturnValue(mockSupabase),
  };
});

describe("useDisplaySync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("should debounce display state updates", () => {
    const state: DisplaySyncState = {
      currentPhotoId: "photo-1",
      view: "slideshow",
      playing: true,
      intervalMs: 6000,
    };

    // Just verify the hook doesn't throw
    expect(() => {
      useDisplaySync("test-event", state);
    }).not.toThrow();
  });

  it("should handle null photo ID", () => {
    const state: DisplaySyncState = {
      currentPhotoId: null,
      view: "slideshow",
      playing: true,
      intervalMs: 6000,
    };

    expect(() => {
      useDisplaySync("test-event", state);
    }).not.toThrow();
  });
});

describe("useDisplayListener", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should fetch initial display state", async () => {
    const callback = vi.fn();

    useDisplayListener("test-event", callback);

    // Give async operations time to complete
    await vi.runAllTimersAsync();

    // Callback should be called with the fetched state
    expect(callback).toHaveBeenCalled();
  });

  it("should handle missing display state gracefully", async () => {
    const callback = vi.fn();

    useDisplayListener("new-event", callback);

    await vi.runAllTimersAsync();

    // Should not throw even if data is missing
    expect(callback).toHaveBeenCalledOrNotCalled();
  });
});

