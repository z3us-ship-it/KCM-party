# KCM Event Ticketing & Management Platform

Multi-event registration, payment reconciliation, and atomic door check-in application built with React, TypeScript, Tailwind CSS, Express, Firebase (Firestore + Google Auth), and versioned PostgreSQL/Supabase migrations.

## Architecture Overview

- **Live Preview Database**: Provisioned with **Firebase Firestore** and **Firebase Auth** (`firebase-applet-config.json`, `firestore.rules`, `src/lib/firestoreStore.ts`) so the running web application persists events, ticket tiers, guest reservations, atomic check-ins, and immutable audit logs securely.
- **PostgreSQL / Supabase Migrations**: Complete multi-event PostgreSQL schema, Row Level Security policies, atomic `check_in_ticket` RPC, server-only `confirm_ticket_payment` settlement RPC, and KCM seed data (`supabase/migrations/202612060001_kcm_ticketing_foundation.sql` and `202612060002_seed_kcm_event.sql`), plus a parameterized `pg.Pool` bridge in `src/db/postgres.ts`.
- **Express Server Integration (`server.ts`)**: Serves Vite/SPA routes and hosts server-side endpoints for payment checkout handoff (`/api/payments/create-checkout-session`), HMAC-verified payment webhooks (`/api/payments/webhook`), email confirmation hooks (`/api/notifications/ticket-confirmation`), and optional PostgreSQL registration (`/api/postgres/register`).

## Setup & Environment Variables

Copy `.env.example` to `.env` (never commit real secrets):

- `DATABASE_URL` or `PGHOST` / `PGPORT` / `PGDATABASE` / `PGUSER` / `PGPASSWORD`: Optional PostgreSQL/Supabase connection for running against PostgreSQL.
- `PAYMENT_PROVIDER`, `PAYMENT_SECRET_KEY`, `PAYMENT_WEBHOOK_SECRET`: Server-side payment gateway credentials (never prefixed with `VITE_`).
- `EMAIL_PROVIDER`, `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM_ADDRESS`: Server-side transactional email credentials (e.g., Resend or SendGrid).

## PostgreSQL / Supabase Migration Steps

1. Apply the foundation migration:
   ```bash
   psql "$DATABASE_URL" -f supabase/migrations/202612060001_kcm_ticketing_foundation.sql
   ```
2. Seed the initial KCM organizer, event (`kcm`), and tiers (`Girls` at `150`, `Boys` at `200`, configurable `currency`):
   ```bash
   psql "$DATABASE_URL" -f supabase/migrations/202612060002_seed_kcm_event.sql
   ```

## Creating the First Organizer & Admin

- **In the live Firebase app**: Sign in via **Organizer Portal -> Sign in with Google** using the bootstrapped owner email (`zeusishim010100@gmail.com`). On first sign-in, the app automatically initializes the `kcm-events` organizer, publishes `KCM Annual Gathering 2026` with `Girls (150)` and `Boys (200)`, and lets you add additional staff/admin UIDs under **Team Access**.
- **In PostgreSQL / Supabase**: After creating the user in `auth.users`, insert one row into `public.organizer_members`:
  ```sql
  insert into public.organizer_members (organizer_id, user_id, role)
  select id, '<AUTH_USER_UUID>', 'owner'
  from public.organizers
  where slug = 'kcm-events';
  ```

## Payment Provider Integration Point

Browser clients can never mark a ticket `paid`. Wire your provider checkout creation in `server.ts` (`POST /api/payments/create-checkout-session`) and configure your gateway webhook to target `POST /api/payments/webhook` with `x-webhook-signature` (HMAC-SHA256 verified against `PAYMENT_WEBHOOK_SECRET`). Upon verification, call `confirmTicketPaymentPg` (or `public.confirm_ticket_payment` via `service_role`).

## Saving to GitHub

This workspace does not hold GitHub push credentials. To push to `https://github.com/z3us-ship-it/KCM-_website-.git` from your local terminal:

```bash
git init
git add .
git commit -m "Build KCM multi-event ticketing platform and migrations"
git branch -M main
git remote add origin https://github.com/z3us-ship-it/KCM-_website-.git
git push -u origin main
```
