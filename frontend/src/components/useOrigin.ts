"use client";

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/**
 * The site's address, e.g. "https://eventgallery.com", for building links.
 * Can be overridden via NEXT_PUBLIC_APP_URL for staging/production deployments.
 * Falls back to window.location.origin in the browser.
 */
export function useOrigin(): string {
  return useSyncExternalStore(
    noSubscribe,
    () => process.env.NEXT_PUBLIC_APP_URL || window.location.origin,
    () => ""
  );
}
