# Event Photo Sharing & Live Gallery

A web app for sharing photos at live events. Participants join an event from its
share link or QR code, upload and browse photos, and can share photos
anonymously. Organizers and administrators manage events, review photo reports,
and display a live gallery on a projector or TV.

## Project overview

This repository contains a Next.js web application, an Express API, and
Supabase database migrations. Authentication uses Supabase Auth. The app
supports participant attendance, event and staff management, photo uploads,
photo reports, analytics, and presenter/audience gallery views.

Some screens support mock data for local UI development. Authentication and
participant event lookup use the configured Supabase project. Set the frontend
API variables to use the Express API for event and photo operations.

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React, Next.js, TypeScript |
| Backend | Node.js, Express, TypeScript |
| Database | Supabase (PostgreSQL), Supabase Auth, Supabase Storage, Supabase Realtime |
| Tests and quality | Vitest, Testing Library, ESLint, Playwright (end-to-end) |
| Hosting | Vercel (frontend), Render (backend) |

## Team

Replace the placeholders with the current project team.

| Role | Description |
| --- | --- |
| Product owner | Project overseeing |
| Analysts | Frontend, Specifications |
| Developers | Backend, Workflows |
| Quality assurance | Automated Testing |

## Deployments

The frontend and backend are deployed independently. Keep separate staging
environments for each service, and configure each environment to use the
intended Supabase project and matching service URLs.

| Environment | Frontend (Vercel) | Backend (Render) |
| --- | --- | --- |
| Staging | https://event-photo-sharing-live-gallery-staging.vercel.app/ | https://event-photo-sharing-live-gallery-app-vpga.onrender.com |
| Production | https://event-photo-sharing-live-gallery-ap.vercel.app/ | https://event-photo-sharing-live-gallery-app.onrender.com |

The Render service definition is in `render.yaml`. Set the backend secrets and
connection strings in the Render dashboard; do not commit them to this
repository. Configure the Vercel environment variables listed below for both
Preview/Staging and Production as appropriate. For the frontend,
`AUTH_BACKEND_URL` is the server-side backend URL used by Next.js rewrites, and
`NEXT_PUBLIC_API_URL` is the browser-facing API URL used by event and photo
requests. Set both to the matching environment's API URL.

The backend exposes `GET /health` for a process health check,
`GET /health/supabase` for a Supabase Data API check, and `GET /health/db` for a
direct PostgreSQL connection check.

## Local development

### Prerequisites

- Node.js 24 or newer (the required version is recorded in `.nvmrc`)
- npm
- A Supabase project for authentication and database-backed features
- PostgreSQL only if you need to run direct database health checks or the
  PostgreSQL integration test

### Install and start

From the repository root:

```sh
npm ci
```

Create and fill in the backend and frontend environment files as described
below, then start each application in a separate terminal:

```sh
npm run dev:backend
npm run dev:frontend
```

The frontend runs at `http://localhost:3000`; the API listens on
`http://localhost:3001` by default. Check `http://localhost:3001/health` to
confirm the API is running.

### Environment files

Copy the example files and provide values from your Supabase project:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
```

On macOS or Linux, the equivalent is:

```sh
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Set the following values:

| Variable | File | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | `backend/.env` | Supabase project URL |
| `SUPABASE_SECRET_KEY` | `backend/.env` | Server-only Supabase key used by the API; never expose it to the browser or commit it |
| `SUPABASE_PUBLISHABLE_KEY` | Both files | Supabase publishable key |
| `DATABASE_URL` | `backend/.env` | Optional direct PostgreSQL connection string for `/health/db` and database integration tests; use an authorized session-pooler connection |
| `NEXT_PUBLIC_SUPABASE_URL` | `frontend/.env.local` | Supabase project URL used by the browser |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `frontend/.env.local` | Supabase publishable key used by the browser |
| `AUTH_BACKEND_URL` | `frontend/.env.local` | Server-side URL for the Express API; defaults to `http://localhost:3001` in development |
| `NEXT_PUBLIC_API_URL` | `frontend/.env.local` | Browser-facing Express API URL for event and photo operations |
| `NEXT_PUBLIC_APP_URL` | `frontend/.env.local` | Optional public app URL used when generating links |
| `NEXT_PUBLIC_USE_MOCK_API` | `frontend/.env.local` | Set to `true` to use mock event/photo data; omit or set to `false` to use the API when `NEXT_PUBLIC_API_URL` is configured |

Frontend `NEXT_PUBLIC_*` variables are embedded at build time. Rebuild and
redeploy the frontend after changing them. Do not commit `.env` files or put
server secrets in `NEXT_PUBLIC_*` variables.

### Supabase setup

1. Create or select the Supabase project for the environment.
2. Set the corresponding Supabase URL and keys in the API, frontend, and
   deployment environment variables.
3. Enable anonymous sign-ins in Supabase Auth for participant joining.
4. Apply the database migrations as described below.
5. Provision staff accounts in Supabase Auth and create their corresponding
   active rows in `staff_users`. Assign the appropriate `admin` or `organizer`
   role.
6. Check the API's Supabase connection at
   `http://localhost:3001/health/supabase`.

Participant attendance uses anonymous Supabase Auth sessions and the submitted
name and email; this flow does not verify participant identity or email.
Anonymous sign-ins are subject to Supabase rate limits. Review abuse prevention,
rate limits, and account-retention needs before enabling this flow in
production. Staff use Supabase email/password authentication.

### Database migrations

Migration files are in `supabase/migrations/`. Apply them separately from
application deployment using the Supabase CLI and an authorized database
connection. Do not run migrations as part of the Vercel build, and do not
execute migration files directly against an existing shared database.

Before pushing migrations to an existing project, have an authorized
administrator verify that its schema matches the migration history. Baseline
existing schema only after verification; marking a migration as applied does
not execute or validate its SQL. Never use migration repair to conceal a
schema mismatch. For future changes, create a new timestamped migration, test
it on a disposable database, and do not edit migrations that have already
been applied. See the
[Supabase migration guide](https://supabase.com/docs/guides/deployment/database-migrations).

For schema tests, use a **disposable local PostgreSQL database**, never a
Supabase project or shared database. The SQL setup and test scripts are under
`supabase/`; run them with `psql -v ON_ERROR_STOP=1 -f <file>` in the order
documented by the applicable test files and migration sequence.

The Supabase secret key bypasses row-level security and must remain server
side. Application tables and analytics views are intended to be accessed by
the backend, not directly by browser clients.

## Application features

- Participants join an active event using its `/e/<share-slug>` link or QR code,
  then upload and browse event photos.
- Participants can choose to hide their name when sharing a photo and can
  report photos for review.
- Organizers manage their assigned events, review photo reports, and use
  analytics and gallery display tools.
- Administrators manage events and organizer accounts, review reports, and
  view analytics.
- The display gallery has a presenter view and a separate audience screen for
  projectors and TVs.
- Mock data can be enabled for frontend development with
  `NEXT_PUBLIC_USE_MOCK_API=true`.

The camera requires HTTPS, except when running on `localhost`. Client-side role
checks improve the user experience but are not a security boundary; API
operations must enforce authentication, authorization, and event membership.

## Quality checks

From the repository root:

```sh
npm run lint
npm test
npm run build
```

The PostgreSQL integration test runs when `DATABASE_URL` is set. GitHub Actions
also starts PostgreSQL and runs lint, tests, and builds on pushes to
`feature/**` and `staging`, and on pull requests targeting `staging` or `main`.
Pull requests to `main` must come from `staging`. Configure GitHub branch
protection or rulesets separately to require successful CI checks before merge.

End-to-end tests and their setup instructions are in `e2e-tests/`.

## Repository layout

```text
frontend/       Next.js web application
backend/        Express API
supabase/       PostgreSQL schema, migrations, and SQL tests
e2e-tests/      Playwright end-to-end tests
render.yaml     Render backend service definition
```
