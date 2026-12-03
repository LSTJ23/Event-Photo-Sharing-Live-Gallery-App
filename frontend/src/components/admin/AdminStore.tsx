"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  initialAdminEvents,
  initialAdminReports,
  initialOrganizers,
  type AdminEvent,
  type AdminReport,
  type EventForm,
  type Organizer,
  type UserForm
} from "@/lib/adminData";
import * as adminApi from "@/lib/adminApi";
import { PHOTOS_ARE_MOCK, removePhotos } from "@/lib/api";
import { listReports, reviewReport, toAdminReport } from "@/lib/reportApi";

// Sample data only in mock mode (NEXT_PUBLIC_USE_MOCK_API=true).

export interface OrganizerCreationModal {
  person: string;
  email: string;
  temporaryPassword: string;
  /** created: a new account. reset: a new temporary password for an existing one. */
  kind?: "created" | "reset";
}

interface AdminStore {
  events: AdminEvent[];
  organizers: Organizer[];
  reports: AdminReport[];
  toast: string;
  loading: boolean;
  loadError: string;
  organizerCreationModal: OrganizerCreationModal | null;
  notify: (message: string) => void;
  getEvent: (id: string) => AdminEvent | undefined;
  getOrganizer: (id: string) => Organizer | undefined;
  createEvent: (form: EventForm) => Promise<void>;
  updateEvent: (id: string, form: EventForm) => Promise<void>;
  createOrganizer: (form: UserForm) => Promise<void>;
  updateOrganizer: (id: string, form: UserForm) => Promise<void>;
  deleteOrganizer: (id: string) => Promise<void>;
  /** New temporary password for an organizer (their old password stops working). */
  resetOrganizerPassword: (id: string) => Promise<void>;
  closeOrganizerCreationModal: () => void;
  /** Past events: tuck away, bring back, or delete for good. */
  archiveEvent: (id: string) => void;
  restoreEvent: (id: string) => void;
  deleteEvent: (id: string) => Promise<void>;
  /** After an admin deletes a reported photo: its reports are marked Removed. */
  photoRemoved: (eventId: string, photoId: string) => void;
  keepReport: (reportId: string) => Promise<void>;
  /** Throws if the photo couldn't be deleted. */
  deleteReportedPhoto: (reportId: string) => Promise<void>;
}

const Context = createContext<AdminStore | null>(null);

export function useAdminStore(): AdminStore {
  const value = useContext(Context);
  if (!value) throw new Error("useAdminStore must be used inside <AdminStoreProvider>");
  return value;
}

export function AdminStoreProvider({ children }: { children: React.ReactNode }) {
  const mockMode = process.env.NEXT_PUBLIC_USE_MOCK_API === "true";
  const [events, setEvents] = useState<AdminEvent[]>(mockMode ? initialAdminEvents : []);
  const [organizers, setOrganizers] = useState<Organizer[]>(mockMode ? initialOrganizers : []);
  const [reports, setReports] = useState<AdminReport[]>(mockMode ? initialAdminReports : []);
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(!mockMode);
  const [loadError, setLoadError] = useState("");
  const [organizerCreationModal, setOrganizerCreationModal] = useState<OrganizerCreationModal | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const notify = useCallback((message: string) => {
    setToast(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 2600);
  }, []);

  useEffect(() => {
    if (mockMode) return;
    let active = true;
    Promise.all([adminApi.listEvents(), adminApi.listOrganizers()])
      .then(([loadedEvents, loadedOrganizers]) => {
        if (!active) return;
        setEvents(loadedEvents);
        setOrganizers(loadedOrganizers);
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : "Could not load admin data.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [mockMode]);

  // loaded separately so a failure here doesn't break the dashboard
  useEffect(() => {
    if (mockMode) return;
    let active = true;
    listReports("admin")
      .then((rows) => { if (active) setReports(rows.map((row) => toAdminReport(row))); })
      .catch((error: unknown) => {
        console.error("Could not load reported photos:", error);
        if (active) notify("Couldn't load reported photos. Refresh to try again.");
      });
    return () => { active = false; };
  }, [mockMode, notify]);

  const value = useMemo<AdminStore>(() => {
    const getOrganizer = (id: string) => organizers.find((o) => o.id === id);
    const archive = async (id: string, archived: boolean) => {
      try {
        const event = await adminApi.setEventArchived(id, archived);
        setEvents((all) => all.map((e) => (e.id === id ? event : e)));
        notify(archived ? "Event archived." : "Event restored.");
      } catch (error) {
        notify(error instanceof Error ? error.message : "Could not update the event.");
      }
    };
    return {
      events,
      organizers,
      reports,
      toast,
      loading,
      loadError,
      organizerCreationModal,
      notify,
      getEvent: (id) => events.find((e) => e.id === id),
      getOrganizer,

      createEvent: async (form) => {
        if (mockMode) throw new Error("Event creation requires the real API. Disable mock mode.");
        const event = await adminApi.createEvent(form);
        setEvents((all) => [...all, event]);
        notify("Event created.");
      },
      updateEvent: async (id, form) => {
        if (mockMode) {
          setEvents((all) => all.map((event) => event.id === id ? {
            ...event, ...form, name: form.name.trim(), venue: form.venue.trim(),
            hashtag: form.hashtag.trim().replace(/^#/, ""), capacity: Number(form.capacity)
          } : event));
          notify("Demo changes saved in memory only.");
          return;
        }
        const event = await adminApi.updateEvent(id, form);
        setEvents((all) => all.map((e) => (e.id === id ? event : e)));
        notify("Changes saved.");
      },

      createOrganizer: async (form) => {
        if (mockMode) {
          // Demo only: the real temporary password comes from the server.
          const organizer: Organizer = {
            id: `org-${Date.now()}`, org: form.org.trim(), person: form.person.trim(),
            email: form.email.trim().toLowerCase(), status: "invited"
          };
          setOrganizers((all) => [...all, organizer]);
          setOrganizerCreationModal({ person: organizer.person, email: organizer.email, temporaryPassword: "Demo-7Kq2x9P!" });
          return;
        }
        const organizerData = await adminApi.createOrganizer(form);
        const organizer: Organizer = {
          id: organizerData.id,
          org: organizerData.organizationName || form.org.trim(),
          person: organizerData.fullName,
          email: organizerData.email,
          status: "invited"
        };
        setOrganizers((all) => [...all, organizer]);
        setOrganizerCreationModal({
          person: organizer.person,
          email: organizer.email,
          temporaryPassword: organizerData.temporaryPassword || ""
        });
      },
      updateOrganizer: async (id, form) => {
        if (mockMode) {
          setOrganizers((all) => all.map((o) => (o.id === id ? { ...o, org: form.org.trim(), person: form.person.trim() } : o)));
          notify("Changes saved");
          return;
        }
        try {
          const updated = await adminApi.updateOrganizer(id, form);
          setOrganizers((all) =>
            all.map((o) => (o.id === id ? updated : o))
          );
          notify("Changes saved");
        } catch (error) {
          notify(error instanceof Error ? error.message : "Could not save changes.");
          throw error;
        }
      },
      deleteOrganizer: async (id) => {
        if (mockMode) {
          setOrganizers((all) => all.filter((o) => o.id !== id));
          notify("Organizer deleted");
          return;
        }
        try {
          await adminApi.deleteOrganizer(id);
          setOrganizers((all) => all.filter((o) => o.id !== id));
          notify("Organizer deleted");
        } catch (error) {
          notify(error instanceof Error ? error.message : "Could not delete organizer.");
          throw error;
        }
      },
      resetOrganizerPassword: async (id) => {
        const organizer = getOrganizer(id);
        if (!organizer) return;
        // Demo only: the real temporary password comes from the server.
        const temporaryPassword = mockMode ? "Demo-R3set8w!" : (await adminApi.resetOrganizerPassword(id)).temporaryPassword;
        setOrganizers((all) => all.map((o) => (o.id === id ? { ...o, status: "invited" } : o)));
        setOrganizerCreationModal({ person: organizer.person, email: organizer.email, temporaryPassword, kind: "reset" });
      },
      closeOrganizerCreationModal: () => {
        setOrganizerCreationModal(null);
      },
      archiveEvent: (id) => {
        if (mockMode) {
          setEvents((all) => all.map((event) => event.id === id ? { ...event, archived: true } : event));
          notify("Demo event archived in memory only.");
          return;
        }
        archive(id, true);
      },
      restoreEvent: (id) => {
        if (mockMode) {
          setEvents((all) => all.map((event) => event.id === id ? { ...event, archived: false } : event));
          notify("Demo event restored in memory only.");
          return;
        }
        archive(id, false);
      },
      deleteEvent: async (id) => {
        if (mockMode) {
          setEvents((all) => all.filter((event) => event.id !== id));
          setReports((all) => all.filter((report) => report.eventId !== id));
          notify("Demo event deleted in memory only.");
          return;
        }
        try {
          await adminApi.deleteEvent(id);
          setEvents((all) => all.filter((event) => event.id !== id));
          setReports((all) => all.filter((report) => report.eventId !== id));
          notify("Event deleted.");
        } catch (error) {
          notify(error instanceof Error ? error.message : "Could not delete the event.");
        }
      },
      keepReport: async (reportId) => {
        if (!mockMode) {
          try {
            await reviewReport("admin", reportId, "dismissed");
          } catch (error) {
            notify(error instanceof Error ? error.message : "Couldn't keep the photo. Try again.");
            return;
          }
        }
        setReports((all) => all.map((r) => (r.id === reportId ? { ...r, state: "kept", decidedByAdmin: true, decidedAt: "Just now" } : r)));
        notify("Photo kept");
      },
      deleteReportedPhoto: async (reportId) => {
        const report = reports.find((r) => r.id === reportId);
        if (!report?.photoId) throw new Error("Report not found.");
        const photoId = report.photoId;
        if (!mockMode) {
          // photo API isn't connected yet
          if (PHOTOS_ARE_MOCK) throw new Error("Deleting photos isn't available yet.");
          // resolve first, deleting the photo cascades to the report
          await reviewReport("admin", reportId, "resolved");
        }
        try {
          await removePhotos(report.eventId, [photoId]);
        } catch (error) {
          if (!mockMode) await reviewReport("admin", reportId, "pending").catch(() => undefined);
          throw error;
        }
        setReports((all) =>
          all.map((r) => (r.eventId === report.eventId && r.photoId === photoId ? { ...r, state: "removed", removedByAdmin: true, decidedAt: "Just now" } : r))
        );
        notify("Photo deleted");
      },
      photoRemoved: (eventId, photoId) => {
        setReports((all) =>
          all.map((r) => (r.eventId === eventId && r.photoId === photoId ? { ...r, state: "removed", removedByAdmin: true, decidedAt: "Just now" } : r))
        );
        notify("Photo deleted");
      }
    };
  }, [events, organizers, reports, toast, notify, loading, loadError, organizerCreationModal, mockMode]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
