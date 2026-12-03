# Event Photo Sharing & Live Gallery

Starter monorepo for a Next.js frontend and an Express API backed by PostgreSQL.

## Requirements

- Node.js 24 or newer
- npm
- PostgreSQL for the API's database integration check

## Project layout

- `frontend/` - Next.js app
- `backend/` - Express API and PostgreSQL connection

## Getting started

Install dependencies from the repository root:

```sh
npm ci
```

Run each app in a separate terminal:

```sh
npm run dev:frontend
npm run dev:backend
```

The API listens on port 3001 by default. Its `/health` route checks the API
process. See the Supabase section below for database connection checks.

## Supabase database

Database changes live in `supabase/migrations/` and are applied separately from
application deployment using the Supabase CLI. The CLI records applied
versions, so a later `db push` skips them. Do not execute migration files
directly on an existing database or run them as part of the Vercel build.

**Existing projects:** The `event-photo-sharing` production project
(`uycqypgyuutzltukdmdb`) has been verified and baselined: migration versions
`20261122150000` and `20261122150100` are recorded as applied. The baseline
records the schema and job that were installed manually; it did not rerun them.

For any other existing project, do not run `supabase db push` until an
authorized administrator has verified its schema and job against the initial
migrations and baselined them as appropriate. Marking a migration as applied
does not run or verify its SQL. Coordinate this one-time step with the project
owner and use Supabase's documented `migration list` and `migration repair`
commands. Never use repair to conceal an unverified mismatch.

For future changes, create a new timestamped migration, test it on a disposable
database, and deploy it separately with the Supabase CLI. Do not edit an
already-applied migration. Follow the
[Supabase migration guide](https://supabase.com/docs/guides/deployment/database-migrations).

The schema stores staff and event attendance, with Supabase Auth sessions for both.
Participants must sign in before uploading; anonymous sharing hides their name
from the gallery, but still records the participant internally. Report reasons
are fixed options, with a nonblank description required for `other`.
Photo files go in the private `event-photos` bucket. If the bucket already
exists, the script preserves its visibility setting and Storage policies:
verify that it is private and its policies do not expose photos.
Legacy verified participant records restrict deletion of their Auth account until
those records are removed or otherwise handled. Guest sessions are linked
separately to attendance records.

Application tables and analytics views are restricted to the backend's
`service_role`; browser clients cannot read them directly or subscribe to
photo rows through Realtime. The login API verifies Supabase Auth sessions,
accepts anonymous sessions only for event participants, and resolves event links
by `share_slug`.
Photo and most dashboard APIs are not implemented yet. When added, they must verify
the session, enforce roles and event membership, use the session's user ID
rather than a client-supplied identity, omit participant identity from anonymous
public responses, and provide signed photo URLs.

### Connect the backend

Copy `backend/.env.example` to `backend/.env` and set `SUPABASE_URL`,
`SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` from the Supabase dashboard. The secret key is server-only:
do not commit it, put it in a frontend variable, or share it in chat. Start the
backend and visit `http://localhost:3001/health/supabase`. A successful response
means the backend could query the `events` table through the Supabase Data API.
Failures return HTTP 503; see the backend log for details.

This connection does not require the PostgreSQL password. For direct PostgreSQL
connections instead, set `DATABASE_URL` to an authorized session-pooler
connection string; `/health/db` checks that separate connection. The integration
test also uses `DATABASE_URL`. Neither health check verifies the login flow.

### Login setup

Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in
`frontend/.env.local` to the same Supabase project. Set `AUTH_BACKEND_URL` to
the Express API's server-reachable URL; it defaults to `http://localhost:3001`
for local development. Next.js proxies `/api/auth/*` and `/api/admin/*` requests to that API.
Set the environment variables for both deployed services as well.

Enable anonymous sign-ins in Supabase Auth and apply the guest attendance
migration before deploying the new participant flow. This enables anonymous
Auth accounts project-wide; review existing RLS policies and add abuse prevention
and rate limits before production use. Guest sign-ins are created by the backend,
so Supabase's per-IP anonymous sign-in limit applies to the backend's egress IP
across all participants. The flow does not currently support CAPTCHA challenges.
Every join creates a guest Auth user, including repeat visits; plan retention and
cleanup of inactive guest accounts without deleting attendance. Plan capacity and
abuse controls accordingly. An administrator must provision staff in Supabase Auth
and create a corresponding active `staff_users` row. Staff with
`must_change_password` set are required to change their password after login.

Participants open an active event's `/e/<share_slug>` link and enter their name
and email without verification. Attendance is matched by normalized email and
event, including across devices; returning guests retain the original name. Anyone
can claim another person's email, so neither identity nor attendance is verified.
Do not use this flow where verified attendance or participant ownership is required.
Staff use their
Supabase email and password; their role is read from `staff_users`, not trusted
from the selected role. Sessions are held and refreshed by Supabase's browser
client. The API verifies bearer tokens and checks membership or staff status.
Admin event creation and the event list use the database. Only active admins
who have changed their password can use the API, and an event must be assigned
to an existing active organizer in `staff_users`. The browser converts selected
local dates and times to UTC; the database generates the event UUID and public
share slug. Failed requests are shown in the form and are not saved in memory.
Event organizer invitations are not sent; provision organizers separately.
Admins can edit, archive, restore, and permanently delete events
(`PUT /api/admin/events/:id`, `PATCH /api/admin/events/:id/archive`,
`DELETE /api/admin/events/:id`). Edits use the same validation as creation and
never change the event id or share link; capacity cannot drop below the photos
already shared. Deleting an event also deletes its participants, photos, and
reports from the database, but not image files in Storage; clean those up
separately. Organizer-side archive, restore, and delete are not yet implemented.The organizer dashboard (`GET /api/organizer/events`) lists only the events
assigned to the signed-in organizer, with the share slug as the event id in its
URLs. Organizer reports, organizer management, and photo/gallery screens still
use mock data (the organizer dashboard shows no reports until they are built).
Do not use production accounts or events for testing.
Set `NEXT_PUBLIC_USE_MOCK_API` to `false` or leave it unset to use admin event
creation. When explicitly set to `true`, the admin dashboard displays sample
events and creation is disabled; demo edits only affect memory.

The guest attendance migration backfills email from existing Auth users and
fails if any existing participant lacks an email or if two records in one event
have the same normalized email. Resolve such data issues before applying it;
do not discard existing attendance or photos. Deploy the migration, Supabase
anonymous Auth setting, backend, and frontend together; the new frontend uses
the new `/api/auth/join` endpoint rather than the old code-verification endpoints.

The second migration enables `pg_cron` and schedules `refresh_event_statuses()`
every minute. Supabase migrations require appropriate administrative access;
the application Data API key alone is not a migration credential.

For schema checks, use a **disposable local PostgreSQL cluster**, not a Supabase
project or an existing shared database. Apply `supabase/schema.test.setup.sql`,
then `supabase/migrations/20261122150000_initial_schema.sql`, then
`supabase/schema.test.sql`, `supabase/guest-attendance.setup.sql`,
`supabase/migrations/20261128120000_unverified_participant_attendance.sql`, and
`supabase/guest-attendance.test.sql`, then
`supabase/migrations/20261201120000_report_reason_not_from_event.sql`,
`supabase/migrations/20261201120100_photo_report_functions.sql`, and
`supabase/photo-reports.test.sql` using `psql` with `-v ON_ERROR_STOP=1 -f <file>`.
The first file creates minimal local Auth and Storage stubs and database roles;
the last rolls back its test data. These stubs do not test the `pg_cron` job.

### Photo reports

Participants report a photo from its single-photo page
(`POST /api/events/:slug/photos/:photoId/reports`), choosing one of the fixed
reasons; `other` needs a short description. Each participant can report a photo
once. The event's organizer (`/api/organizer/reports`) and site admins
(`/api/admin/reports`, every event) list reports and set their status with
`PATCH .../reports/:id` and `{ "status": "dismissed" | "resolved" | "pending" }`:
dismissed keeps the photo, resolved means it was deleted, and pending reopens it.
A new report on a kept photo reopens it. Reviews are written to `audit_logs`.
Reporters are always anonymous to staff.

The logic lives in database functions (`submit_photo_report`,
`list_photo_reports`, `review_photo_report`) that only `service_role` can call.
Deleting a reported photo uses the same photo deletion as the event gallery
(`removePhotos` in `frontend/src/lib/api.ts`). Deleting a photo permanently also
deletes its report, so the dashboard resolves the report first and reopens it if
the deletion fails. Until the photo API is connected (`NEXT_PUBLIC_API_URL`
set and mock mode off), the dashboards refuse to delete reported photos.

## Checks

From the repository root:

```sh
npm run lint
npm test
npm run build
```

The frontend and API have unit tests. The PostgreSQL integration test runs when `DATABASE_URL` is set; CI starts a PostgreSQL service and runs that test against it.

## Continuous integration

GitHub Actions runs the checks above when code is pushed to `feature/**` or `staging`, and for pull requests targeting `staging` or `main`. Pull requests to `main` must come from `staging`. To block merges until the checks pass, configure branch protection rules or rulesets for the protected branches in GitHub and require the `CI / validate` status check; the workflow file alone does not enforce merge restrictions.

Manual QA, staging approval, and production deployment remain separate release-phase activities; this CI workflow does not deploy the application.

## Participant flow (frontend)

Routes in `frontend/src/app`:

| Route | Screen |
| --- | --- |
| `/portal` | Login: participants verify an email code for the selected event; organizers and admins use their staff credentials. Without an event, participants are asked to open an event link or scan its QR code. |
| `/e/<eventId>` | The event's public share link (also what its QR code holds). Opens participant access, then the terms and event camera; staff can switch to dashboard access. |
| `/scan` | Existing in-app QR scanner, not used by the normal access flow |
| `/e/<eventId>/terms` | Participant terms and conditions, shown after joining and before the camera |
| `/e/<eventId>/camera` | Camera: take a photo or choose one from the album |
| `/e/<eventId>/preview` | 02 Photo preview |
| `/e/<eventId>/share` | 03 Share photo (with name or anonymously), then 03b "Photo shared!" |
| `/e/<eventId>/gallery` | 04 Event gallery (All Photos / Live Gallery; `?view=live` opens Live Gallery) |
| `/e/<eventId>/photos/<photoId>` | 05 Single photo, with Report: pick a reason from a dropdown (Other asks for a few words); the organizer reviews it |

Display gallery (present mode for a projector or TV), in `frontend/src/app/display`:

| Route | Screen |
| --- | --- |
| `/display/<eventId>` | Presenter view, like PowerPoint's: the current photo as the audience sees it, up next, a timer, `5 / 24`, play/pause, previous/next, slideshow or grid, photo speed, show or hide the QR code, and every photo to jump to. Keys: arrows or a clicker (PageUp/PageDown), Space, G, Q. Opened from the organizer's and the admin's gallery |
| `/display/<eventId>/screen` | Audience screen for the projector or TV: just the photos and the QR code. "Open audience screen" opens it in its own window (drag it to the projector, press F); it follows the presenter view through a `BroadcastChannel` in the same browser. Opened on its own, it plays the slideshow by itself |

Organizer dashboard (phone and desktop), in `frontend/src/app/(organizer)`:

The organizer pages have a sidebar like the admin's (a menu on phones and tablets).

| Route | Screen |
| --- | --- |
| `/events` | The organizer's live and upcoming events: Gallery, Analytics, QR code, and reported photos to review |
| `/past-events` | Events that have ended: Download all photos (zip), Archive / Restore, Delete. Archived events have their own tab |
| `/events/<eventId>/analytics` | Photos, participants, photos per hour, and the photo limit |
| `/events/<eventId>/qr` | The event's QR code and share link (copy or download) |
| `/events/<eventId>/gallery` | 06 The event's gallery: all photos, with Display gallery, Manage photos and the share link (07–08) |
| `/events/<eventId>/gallery/manage` | 09 Manage gallery: details, share link and QR code, remove photos (09b confirmation) |
| `/reports` and `/reports/<id>` | Reported photos, and one report with Delete photo / Keep photo |
| `/login` | Redirects to `/portal` |

Admin dashboard (phone and desktop), in `frontend/src/app/admin`, with a sidebar (a menu on phones). Admins create events and choose the event organizer for each one (the organizer gets an email invite), and create and edit organizer accounts. Admins can review reported photos for every event, and keep or delete them, just like each event's organizer can for their own events.

Admin pages opened from another page carry `?from=<that page>`, so Back, Cancel and Save return there (from the dashboard, back to the dashboard). Opened from the sidebar, they return to their usual list.

| Route | Screen |
| --- | --- |
| `/admin` | Home: Needs your attention (reported photos waiting for an organizer, galleries nearly full, events with no start time, unaccepted invites), Create Event, Manage Events, Create User, Manage Users, and the Report Logs overview |
| `/admin/events` | Manage Events: Current, Past events and Archived tabs, search. Current: Edit / Gallery / QR. Past and archived: Gallery, Download all photos, Archive / Restore, Delete |
| `/admin/events/<id>/gallery` | The event's photos, inside the admin: Display gallery, QR code, share link, and select photos to delete |
| `/admin/events/create` | Create Event: name, venue, organizer, photo capacity, and when it starts and ends (date and time each; hashtag optional) |
| `/admin/events/<id>/edit` | Edit Event |
| `/admin/users` | Manage Users: search, and Edit on each organizer |
| `/admin/users/create` | Create User: organizer name, person name, email |
| `/admin/users/<id>/edit` | Edit User |
| `/admin/reports` | Report Logs: totals and reported photos. Click a photo for details in a popup, with Keep and Delete |
| `/admin/analytics` | Analytics: totals (events, participants, pictures), top events by participants and by pictures, and a per-event table of participants and pictures uploaded, sorted by date, most participants or most pictures |

Until the API exists, the admin pages use sample data from `frontend/src/lib/adminData.ts`, kept in memory by `frontend/src/components/admin/AdminStore.tsx` (each action there is marked for the backend).

The frontend checks the signed-in role before showing dashboards. These client-side gates are not security boundaries: future dashboard and photo APIs must independently verify the session, role, first-login password flag, and event permissions.

QR codes are drawn by `frontend/src/lib/qr.ts` (no extra packages needed).
There are no event codes: participants join by opening the share link or scanning the QR code with their phone's camera. Staff can open the same link and choose organizer or admin login, or use `/portal` directly.

Until the photo API exists, the frontend uses in-browser mock photo data from `frontend/src/lib/mockApi.ts`. Authentication and participant event lookup always use the login API and require a real active event. You can configure `NEXT_PUBLIC_API_URL` and set `NEXT_PUBLIC_USE_MOCK_API=true` to keep using mock data while the photo API is being built (see `.env.example`). When the backend implements the routes listed at the top of `frontend/src/lib/api.ts` and allows your frontend origin through CORS, unset the mock flag or set it to `false` to use the API. Without an API URL, the frontend continues to use mock data. These public variables are embedded at build time, so redeploy after changing them.

The camera only works on `https://` pages or `localhost`.
