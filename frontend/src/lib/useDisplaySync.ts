import { useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";

export interface DisplaySyncState {
  currentPhotoId: string | null;
  view: "slideshow" | "grid";
  playing: boolean;
  intervalMs: number;
}

let supabaseClient: ReturnType<typeof createClient> | null = null;

function getSupabaseClient() {
  if (!supabaseClient) {
    supabaseClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
  }
  return supabaseClient;
}

/** Syncs display state to Supabase for real-time broadcast to participants */
export function useDisplaySync(eventId: string, state: DisplaySyncState) {
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>();

  useEffect(() => {
    // Clear any pending sync
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }

    // Debounce: wait 500ms after changes before syncing
    syncTimeoutRef.current = setTimeout(async () => {
      const supabase = getSupabaseClient();

      try {
        await supabase.from("display_state").upsert(
          {
            event_id: eventId,
            current_photo_id: state.currentPhotoId,
            view: state.view,
            playing: state.playing,
            interval_ms: state.intervalMs,
            updated_at: new Date().toISOString()
          },
          { onConflict: "event_id" }
        );
      } catch {
        // Silently fail - display state sync is not critical
      }
    }, 500);

    return () => {
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current);
      }
    };
  }, [eventId, state]);
}

/** Hook for participants to listen to display state changes */
export function useDisplayListener(
  eventId: string,
  onStateChange: (state: DisplaySyncState | null) => void
) {
  useEffect(() => {
    if (!eventId) return;

    const supabase = getSupabaseClient();
    let subscriptionUnsubscribe: (() => void) | undefined;

    // Initial fetch
    (async () => {
      try {
        const { data } = await supabase
          .from("display_state")
          .select("*")
          .eq("event_id", eventId)
          .single();

        if (data) {
          onStateChange({
            currentPhotoId: (data as any).current_photo_id,
            view: (data as any).view,
            playing: (data as any).playing,
            intervalMs: (data as any).interval_ms
          });
        }
      } catch {
        // No display state yet
      }

      // Subscribe to real-time updates
      const subscription = supabase
        .channel(`display_state:event_id=eq.${eventId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "display_state",
            filter: `event_id=eq.${eventId}`
          },
          (payload) => {
            const data = payload.new as any;
            if (data) {
              onStateChange({
                currentPhotoId: data.current_photo_id,
                view: data.view,
                playing: data.playing,
                intervalMs: data.interval_ms
              });
            }
          }
        )
        .subscribe();

      subscriptionUnsubscribe = () => subscription.unsubscribe();
    })();

    return () => {
      subscriptionUnsubscribe?.();
    };
  }, [eventId, onStateChange]);
}

