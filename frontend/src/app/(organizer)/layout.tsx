import { Suspense } from "react";
import { OrganizerOnly } from "@/components/OrganizerOnly";
import { OrganizerShell } from "@/components/organizer/OrganizerShell";
import { OrganizerDataGate, OrganizerStoreProvider } from "@/components/organizer/OrganizerStore";

// The organizer dashboard: /events and /reports. The "(organizer)"
// folder groups these pages under their own top bar and styles without adding
// anything to their web addresses, and keeps them apart from the participant
// (phone) and admin pages.
export default function OrganizerLayout({ children }: { children: React.ReactNode }) {
  return (
    <OrganizerOnly>
      <OrganizerStoreProvider>
        <OrganizerShell>
          {/* Pages read ?from= and ?photo= (useSearchParams), which needs a Suspense boundary. */}
          <Suspense fallback={null}><OrganizerDataGate>{children}</OrganizerDataGate></Suspense>
        </OrganizerShell>
      </OrganizerStoreProvider>
    </OrganizerOnly>
  );
}
