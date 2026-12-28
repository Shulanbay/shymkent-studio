# Shymkent Studio: architecture for new developers

Start here. This page is the map; the details live in the documents it links.

- Live site: https://shymkent.studio (Russian at `/`, Kazakh at `/kk`; staff CRM at `/admin`)
- Production deploys from `main` (Vercel project `shymkent-studio`, region fra1).
- A `Dockerfile` exists for self-hosting; Vercel is the current host.

## Stack

| Layer | Tool |
|-------|------|
| Framework | Next.js 15.5 (App Router), React 19, TypeScript, Tailwind |
| Database | PostgreSQL through Prisma (`prisma/schema.prisma`, migrations in `prisma/migrations/`) |
| Auth | Own implementation: Argon2id passwords, DB sessions, one-time email login links |
| Payments | ePay (Halyk Homebank), amounts in KZT |
| Email | SMTP (Gmail app password today), sent from an outbox queue |
| Google | Calendar + Sheets/Apps Script; OAuth refresh token stored encrypted |
| Tests | Vitest unit + integration (needs a test DB), Playwright E2E (`e2e/`) |

## Folder map

```
app/
  [lang]/          public site in ru/kk (middleware rewrites unprefixed URLs to lang=ru)
  admin/           login + (panel)/ = CRM: bookings, clients, leads, tasks, payments, settings ...
  api/
    bookings, tours, landing-leads    public forms (guardPublicPost: Origin check, rate limit, honeypot)
    availability, availability/days   free slots
    pay/[token]/*, payments/epay/callback   online payment
    auth/login, auth/callback         Google OAuth for the owner
    cron/outbox                        hourly queue run (CRON_SECRET)
    office/v1/snapshot                 feed for the AI office (OFFICE_API_TOKEN)
    health, ready, public/site-config, analytics/collect
components/        site sections, booking, admin, landing, pay
lib/
  auth/            session.ts, permissions.ts (RBAC), password.ts, email-login.ts, tokens.ts
  bookings/, tours/, landing/, payments/ (epay), outbox/ (jobs, transports, process)
  db.ts (Prisma client), env-schema.ts (refuses to start with weak/missing secrets in production)
  rate-limit.ts, sanitize.ts, log.ts (JSON logs with personal data masked)
middleware.ts      request id, language routing, CSP, first redirect for /admin without cookie
prisma/            schema + migrations + seed
scripts/           outbox worker, DB backup / restore check / drift check, owner password reset
```

## Main flows

- Booking or tour request: the form posts to `/api/bookings` or `/api/tours`; the server
  validates with Zod, computes the price itself, saves to PostgreSQL (an `EXCLUDE`
  constraint makes double booking impossible) and only then answers success.
- Side effects (emails, Calendar, Sheets, ad conversions) are written as `IntegrationJob`
  rows in the same transaction and processed afterwards by the outbox (`lib/outbox`), so a
  failing email never loses a booking. The hourly cron and an immediate trigger both run it.
- Payment: the client opens `/pay/[token]`, pays in ePay, ePay calls
  `/api/payments/epay/callback`; the per-payment secret is checked and the status is
  re-read from ePay. Posted payment rows are immutable (DB trigger); corrections are reversals.

## Security model

Full list: `docs/SECURITY.md`. In short: every admin page, action and API checks the
permission on the server (`requirePermission` / `assertPermission`); middleware only drops
requests without a cookie. Sessions are 256-bit tokens stored as SHA-256, 24 h idle / 7 days
max. Login is rate limited per account and per IP. Strict CSP and security headers.

## Data model

Prisma models: User, Session, LoginToken, Client, Lead, Room, Service, Booking, Payment,
ProductionTask, TaskComment, TourRequest, ActivityLog, IntegrationJob, Setting, RateLimit,
AnalyticsSession, AnalyticsEvent, MarketingAttribution, AdSpend, LandingPage.

## Environment variables

Full list in `.env.example`; `npm run env:check` validates a local setup. Critical:
`DATABASE_URL`, `AUTH_SECRET` (also encrypts the Google token), `CRON_SECRET`,
`OFFICE_API_TOKEN`, `EPAY_*`, `SMTP_*` / `GMAIL_*`, `GOOGLE_CLIENT_*`, `TRUSTED_PROXY_COUNT`.

## Working rules

- Branch from `main`, run `npm run typecheck && npm run test:unit`, open a pull request.
- Schema change: `npm run db:migrate` locally creates a migration; production applies it with
  `npm run db:deploy:prod` (see `docs/DEPLOYMENT.md`).
- Back up before risky changes: `docs/BACKUP_RESTORE.md`.

## Further reading

`README.md`, `docs/OWNER_HANDOFF.md`, `docs/OPERATIONS.md`, `docs/DEPLOYMENT.md`,
`docs/INTEGRATIONS.md`, `docs/SECURITY.md`, `docs/BACKUP_RESTORE.md`, `BOOKING_SETUP.md`.
