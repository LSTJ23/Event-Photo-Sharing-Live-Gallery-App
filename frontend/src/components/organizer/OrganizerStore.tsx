"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  initialEvents,
  initialReports,
  type OrganizerEvent,
  type PhotoReport
} from "@/lib/organizerData";
import { deleteOrganizerEvent, listOrganizerEvents, setOrganizerEventArchived } from "@/lib/organizerApi";
import styles from "@/components/organizer.module.css";

interface OrganizerStore {
  events: OrganizerEvent[];
  reports: PhotoReport[];
  toast: string;
  loading: boolean;
  loadError: string;
  notify: (message: string) => void;
  getEvent: (id: string) => OrganizerEvent | undefined;
  getReport: (id: string) => PhotoReport | undefined;
  /** Open reports, for one event or all of them. */
  pendingCount: (eventId?: string) => number;
  unreadCount: number;
  markRead: (reportId: number) => void;
  /** After a photo is deleted from the gallery: its reports are marked Deleted. */
  photoDeleted: (eventId: string, galleryPhotoId: string) => void;
  keepReport: (reportId: number) => void;
  /** Past events: tuck away, bring back, or delete for good. */
  archiveEvent: (eventId: string) => void;
  restoreEvent: (eventId: string) => void;
  deleteEvent: (eventId: string) => void;
}

const Context = createContext<OrganizerStore | null>(null);

export function useOrganizerStore(): OrganizerStore {
  const value = useContext(Context);
  if (!value) throw new Error("useOrganizerStore must be used inside <OrganizerStoreProvider>");
  return value;
}

/** Shows a loading or error message until the organizer's events have loaded. */
export function OrganizerDataGate({ children }: { children: React.ReactNode }) {
  const { loading, loadError } = useOrganizerStore();
  if (loading) return <p className={styles.empty}>Loading your events…</p>;
  if (loadError) return <p className={styles.empty} role="alert">{loadError}</p>;
  return <>{children}</>;
}

/** Loads the signed-in organizer's events; sample events and reports are used only when NEXT_PUBLIC_USE_MOCK_API is "true". */
export function OrganizerStoreProvider({ children }: { children: React.ReactNode }) {
  const mockMode = process.env.NEXT_PUBLIC_USE_MOCK_API === "true";
  const [events, setEvents] = useState<OrganizerEvent[]>(mockMode ? initialEvents : []);
  const [reports, setReports] = useState<PhotoReport[]>(mockMode ? initialReports : []);
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(!mockMode);
  const [loadError, setLoadError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const notify = useCallback((message: string) => {
    setToast(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 2200);
  }, []);

  useEffect(() => {
    if (mockMode) return;
    let active = true;
    listOrganizerEvents()
      .then((loaded) => { if (active) setEvents(loaded); })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : "Could not load your events.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [mockMode]);

  const markRead = useCallback(
    (reportId: number) =>
      setReports((all) => all.map((r) => (r.id === reportId && r.unread ? { ...r, unread: false } : r))),
    []
  );

  const value = useMemo<OrganizerStore>(() => {
    const archive = async (eventId: string, archived: boolean) => {
      try {
        const updated = await setOrganizerEventArchived(eventId, archived);
        setEvents((all) => all.map((e) => (e.id === eventId ? updated : e)));
        notify(archived ? "Event archived" : "Event restored to Past events");
      } catch (error) {
        notify(error instanceof Error ? error.message : "Could not update the event.");
      }
    };
    return {
      events,
      reports,
      toast,
      loading,
      loadError,
      notify,
      getEvent: (id) => events.find((e) => e.id === id),
      getReport: (id) => reports.find((r) => r.id === Number(id)),
      pendingCount: (eventId) => reports.filter((r) => r.state === "open" && (!eventId || r.eventId === eventId)).length,
      unreadCount: reports.filter((r) => r.unread && r.state === "open").length,
      markRead,
      photoDeleted: (eventId, galleryPhotoId) => {
        setReports((all) =>
          all.map((r) => (r.eventId === eventId && r.galleryPhotoId === galleryPhotoId ? { ...r, state: "deleted", unread: false } : r))
        );
        notify("Photo deleted");
      },
      keepReport: (reportId) => {
        setReports((all) => all.map((r) => (r.id === reportId ? { ...r, state: "kept", unread: false } : r)));
        notify("Photo kept");
      },
      // TODO (backend): archive, restore and delete need API calls.
      archiveEvent: (eventId) => {
        if (!mockMode) return archive(eventId, true);
        setEvents((all) => all.map((e) => (e.id === eventId ? { ...e, archived: true } : e)));
        notify("Event archived");
      },
      restoreEvent: (eventId) => {
        if (!mockMode) return archive(eventId, false);
        setEvents((all) => all.map((e) => (e.id === eventId ? { ...e, archived: false } : e)));
        notify("Event restored to Past events");
      },
      deleteEvent: (eventId) => {
        if (!mockMode) {
          return deleteOrganizerEvent(eventId).then(
            () => {
              setEvents((all) => all.filter((e) => e.id !== eventId));
              notify("Event deleted");
            },
            (error) => notify(error instanceof Error ? error.message : "Could not delete the event.")
          );
        }
        setEvents((all) => all.filter((e) => e.id !== eventId));
        setReports((all) => all.filter((r) => r.eventId !== eventId));
        notify("Event deleted");
      }
    };
  }, [events, reports, toast, loading, loadError, mockMode, notify, markRead]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
