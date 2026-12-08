import { useEffect, useRef } from "react";
import { getSupabase } from "./supabase";

export interface DisplaySyncState {
  currentPhotoId: string | null;
  view: "slideshow" | "grid";
  playing: boolean;
  intervalMs: number;
}

interface DisplayStateRow {
  event_id: string;
  current_photo_id: string | null;
  view: "slideshow" | "grid";
  playing: boolean;
  interval_ms: number;
  updated_at: string;
}

/** Syncs display state to Supabase for real-time broadcast to participants */
export function useDisplaySync(eventId: string, state: DisplaySyncState): void {
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Clear any pending sync
    if (syncTimeoutRef.current !== null) {
      clearTimeout(syncTimeoutRef.current);
    }

    // Debounce: wait 500ms after changes before syncing
    syncTimeoutRef.current = setTimeout(() => {
      const supabase = getSupabase();

      const displayState: DisplayStateRow = {
        event_id: eventId,
        current_photo_id: state.currentPhotoId,
        view: state.view,
        playing: state.playing,
        interval_ms: state.intervalMs,
        updated_at: new Date().toISOString(),
      };

      supabase
        .from("display_state")
        .upsert([displayState])
        .catch(() => {
          // Silently fail - display state sync is not critical
        });
    }, 500);

    return () => {
      if (syncTimeoutRef.current !== null) {
        clearTimeout(syncTimeoutRef.current);
      }
    };
  }, [eventId, state.currentPhotoId, state.view, state.playing, state.intervalMs]);
}

/** Hook for participants to listen to display state changes */
export function useDisplayListener(
  eventId: string,
  onStateChange: (state: DisplaySyncState | null) => void
): void {
  useEffect(() => {
    if (!eventId) return;

    const supabase = getSupabase();
    let subscriptionCleanup: (() => void) | null = null;

    // Initial fetch
    supabase
      .from("display_state")
      .select("*")
      .eq("event_id", eventId)
      .single()
      .then(({ data }) => {
        if (data) {
          const row = data as DisplayStateRow;
          onStateChange({
            currentPhotoId: row.current_photo_id,
            view: row.view,
            playing: row.playing,
            intervalMs: row.interval_ms,
          });
        }
      })
      .catch(() => {
        // No display state yet
      })
      .then(() => {
        // Subscribe to real-time updates
        const subscription = supabase
          .channel(`display_state:event_id=eq.${eventId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "display_state",
              filter: `event_id=eq.${eventId}`,
            },
            (payload) => {
              const data = payload.new as DisplayStateRow | null;
              if (data) {
                onStateChange({
                  currentPhotoId: data.current_photo_id,
                  view: data.view,
                  playing: data.playing,
                  intervalMs: data.interval_ms,
                });
              }
            }
          )
          .subscribe();

        subscriptionCleanup = () => subscription.unsubscribe();
      });

    return () => {
      subscriptionCleanup?.();
    };
  }, [eventId, onStateChange]);
}

