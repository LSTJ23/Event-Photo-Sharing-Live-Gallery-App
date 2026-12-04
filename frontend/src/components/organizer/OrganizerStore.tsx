"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  initialEvents,
  initialReports,
  type OrganizerEvent,
  type PhotoReport
} from "@/lib/organizerData";
import { deleteOrganizerEvent, listOrganizerEvents, setOrganizerEventArchived, getOrganizerEventAnalytics } from "@/lib/organizerApi";
import { PHOTOS_ARE_MOCK, removePhotos } from "@/lib/api";
import { listReports, reviewReport, toPhotoReport } from "@/lib/reportApi";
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
  markRead: (reportId: string) => void;
  /** After a photo is deleted from the gallery: its reports are marked Deleted. */
  photoDeleted: (eventId: string, galleryPhotoId: string) => void;
  keepReport: (reportId: string) => Promise<void>;
  /** Throws if the photo couldn't be deleted. */
  deleteReportedPhoto: (reportId: string) => Promise<void>;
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
  const analyticsFetched = useRef<Set<string>>(new Set());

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

  // loaded separately so a failure here doesn't break the dashboard
  useEffect(() => {
    if (mockMode) return;
    let active = true;
    listReports("organizer")
      .then((rows) => { if (active) setReports(rows.map((row) => toPhotoReport(row))); })
      .catch((error: unknown) => {
        console.error("Could not load reported photos:", error);
        if (active) notify("Couldn't load reported photos. Refresh to try again.");
      });
    return () => { active = false; };
  }, [mockMode, notify]);

  // Fetch analytics for each event
  useEffect(() => {
    if (mockMode || events.length === 0 || loading) return;
    let active = true;

    const eventsNeedingAnalytics = events.filter((e) => !analyticsFetched.current.has(e.id));
    if (eventsNeedingAnalytics.length === 0) return;

    const fetchAnalytics = async () => {
      const updatedEvents = await Promise.all(
        events.map(async (event) => {
          if (analyticsFetched.current.has(event.id)) {
            return event;
          }
          try {
            const hours = await getOrganizerEventAnalytics(event.id);
            analyticsFetched.current.add(event.id);
            return { ...event, hours };
          } catch (error) {
            console.error(`Could not load analytics for event ${event.id}:`, error);
            return event;
          }
        })
      );

      if (active) setEvents(updatedEvents);
    };

    fetchAnalytics();
    return () => { active = false; };
  }, [mockMode, loading, events]);

  const markRead = useCallback(
    (reportId: string) =>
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
      getReport: (id) => reports.find((r) => r.id === id),
      pendingCount: (eventId) => reports.filter((r) => r.state === "open" && (!eventId || r.eventId === eventId)).length,
      unreadCount: reports.filter((r) => r.unread && r.state === "open").length,
      markRead,
      photoDeleted: (eventId, galleryPhotoId) => {
        setReports((all) =>
          all.map((r) => (r.eventId === eventId && r.galleryPhotoId === galleryPhotoId ? { ...r, state: "deleted", unread: false } : r))
        );
        notify("Photo deleted");
      },
      keepReport: async (reportId) => {
        if (!mockMode) {
          try {
            await reviewReport("organizer", reportId, "dismissed");
          } catch (error) {
            notify(error instanceof Error ? error.message : "Couldn't keep the photo. Try again.");
            return;
          }
        }
        setReports((all) => all.map((r) => (r.id === reportId ? { ...r, state: "kept", unread: false } : r)));
        notify("Photo kept");
      },
      deleteReportedPhoto: async (reportId) => {
        const report = reports.find((r) => r.id === reportId);
        if (!report) throw new Error("Report not found.");
        if (!mockMode) {
          // photo API isn't connected yet
          if (PHOTOS_ARE_MOCK) throw new Error("Deleting photos isn't available yet.");
          // resolve first, deleting the photo cascades to the report
          await reviewReport("organizer", reportId, "resolved");
        }
        try {
          await removePhotos(report.eventId, [report.galleryPhotoId]);
        } catch (error) {
          if (!mockMode) await reviewReport("organizer", reportId, "pending").catch(() => undefined);
          throw error;
        }
        setReports((all) =>
          all.map((r) => (r.eventId === report.eventId && r.galleryPhotoId === report.galleryPhotoId ? { ...r, state: "deleted", unread: false } : r))
        );
        notify("Photo deleted");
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
