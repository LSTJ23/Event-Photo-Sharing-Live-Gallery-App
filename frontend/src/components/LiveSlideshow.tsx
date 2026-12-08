"use client";
/* eslint-disable @next/next/no-img-element -- photo URLs can be blob: or any storage host */

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useDisplayListener, type DisplaySyncState } from "@/lib/useDisplaySync";
import type { Photo } from "@/lib/types";
import styles from "./flow.module.css";

/**
 * Cycles through photos, synced with the presenter's display screen.
 * If a presenter is controlling the display AND playing, shows what they're showing.
 * If presenter is paused or no presenter active, cycles through the newest photos every 10 seconds.
 * Pass `className` to size it (e.g. a big projector view).
 */
export function LiveSlideshow({ photos, className }: { photos: Photo[]; className?: string }) {
  const { eventId } = useParams<{ eventId?: string }>();
  const [index, setIndex] = useState(0);
  const [displayState, setDisplayState] = useState<DisplaySyncState | null>(null);
  const recent = photos.slice(0, 20);

  // Listen to display state changes from the presenter
  const handleStateChange = useCallback(
    (state: DisplaySyncState | null) => {
      setDisplayState(state);
      // Only sync to presenter's photo if they are actively playing
      if (state?.playing && state?.currentPhotoId && recent.length > 0) {
        // Find the photo in the recent list
        const displayedIndex = recent.findIndex((p) => p.id === state.currentPhotoId);
        if (displayedIndex !== -1) {
          setIndex(displayedIndex);
        }
      }
    },
    [recent]
  );

  useDisplayListener(eventId || "", handleStateChange);

  // Auto-advance if presenter is not actively playing
  // If presenter exists but is paused, we still auto-advance
  // If no presenter at all, we auto-advance
  useEffect(() => {
    if (displayState?.playing) {
      // Presenter is actively playing, don't auto-advance
      return;
    }
    const timer = setInterval(() => setIndex((i) => i + 1), 10000);
    return () => clearInterval(timer);
  }, [displayState?.playing]);

  const photo = recent[index % recent.length];

  return (
    <div className={`${styles.live} ${className ?? ""}`} aria-live="polite">
      <img key={photo.id} src={photo.url} alt={`Photo shared by ${photo.sharedBy}`} />
      <span className={styles.liveBadge}>LIVE</span>
      <div className={styles.liveCaption}>Shared by {photo.sharedBy}</div>
    </div>
  );
}


