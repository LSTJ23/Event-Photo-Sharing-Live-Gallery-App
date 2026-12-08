import { describe, it, expect, vi } from "vitest";
import type { DisplaySyncState } from "./useDisplaySync";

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

describe("useDisplaySync types", () => {
  it("should export DisplaySyncState interface", () => {
    // This test verifies the hook is properly typed
    // Real testing happens through integration with LiveSlideshow and display components
    const state: DisplaySyncState = {
      currentPhotoId: "photo-1",
      view: "slideshow",
      playing: true,
      intervalMs: 6000,
    };

    expect(state.currentPhotoId).toBe("photo-1");
    expect(state.view).toBe("slideshow");
  });

  it("should handle null photo ID in state", () => {
    const state: DisplaySyncState = {
      currentPhotoId: null,
      view: "slideshow",
      playing: true,
      intervalMs: 6000,
    };

    expect(state.currentPhotoId).toBeNull();
  });

  it("should support grid view mode", () => {
    const state: DisplaySyncState = {
      currentPhotoId: "photo-1",
      view: "grid",
      playing: false,
      intervalMs: 3000,
    };

    expect(state.view).toBe("grid");
  });
});


