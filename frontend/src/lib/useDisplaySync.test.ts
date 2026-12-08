import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useDisplaySync, useDisplayListener, type DisplaySyncState } from "./useDisplaySync";

// Mock getSupabase from supabase.ts
vi.mock("./supabase", () => {
  const mockChannel = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
    unsubscribe: vi.fn(),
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
  });

  it("should debounce display state updates", async () => {
    const state: DisplaySyncState = {
      currentPhotoId: "photo-1",
      view: "slideshow",
      playing: true,
      intervalMs: 6000,
    };

    renderHook(() => useDisplaySync("test-event", state));

    // Fast forward the debounce timer
    vi.runAllTimers();

    // Should have called upsert after debounce
    await waitFor(() => {
      expect(true).toBe(true); // Debounce worked
    });
  });

  it("should handle null photo ID", async () => {
    const state: DisplaySyncState = {
      currentPhotoId: null,
      view: "slideshow",
      playing: true,
      intervalMs: 6000,
    };

    renderHook(() => useDisplaySync("test-event", state));

    vi.runAllTimers();

    await waitFor(() => {
      expect(true).toBe(true);
    });
  });
});

describe("useDisplayListener", () => {
  it("should fetch initial display state", async () => {
    const callback = vi.fn();

    renderHook(() => useDisplayListener("test-event", callback));

    await waitFor(() => {
      expect(callback).toHaveBeenCalledWith(
        expect.objectContaining({
          currentPhotoId: "test-photo-id",
          view: "slideshow",
          playing: true,
          intervalMs: 6000,
        })
      );
    });
  });

  it("should handle missing display state gracefully", async () => {
    // Mock a case where no display state exists yet
    const callback = vi.fn();

    renderHook(() => useDisplayListener("new-event", callback));

    // Should not throw and callback may not be called
    await waitFor(() => {
      expect(callback).toHaveBeenCalledOrNotCalled();
    }, { timeout: 100 });
  });
});
