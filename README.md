# MediTrack

**Live site: <https://meditrack-eight-xi.vercel.app>** (press "Try the demo", no sign-up needed)

Smart medicine inventory and expiry management for small pharmacies. It combines sales speed, batch
expiry dates and supplier return windows to show how much money is about to be lost, and what to do
about it today. The idea and architecture are in [docs/PLAN.md](docs/PLAN.md), and the
look and shared UI pieces in [docs/DESIGN.md](docs/DESIGN.md).

Built with Next.js, TypeScript and PostgreSQL (hosted on [Neon](https://neon.com) when online),
using Drizzle for queries and migrations.

## What is in it

- Separate workspace per pharmacy, with **owner** and **staff** roles
- Password reset by email link
- Medicines, batches, suppliers, stock-in
- Sale counter that sells the earliest-expiry batch first and never sells expired stock
- Atomic stock updates, so two counters cannot sell the same units
- Money at risk, action center, charts, low-stock and expiry alerts
- CSV and PDF reports

## Run it on your computer

You need Node.js 22.9 or newer. A local PostgreSQL server comes with the libraries, so there is
nothing else to install.

1. Install the libraries:

   ```bash
   npm install
   ```

2. Create `.env.local` by copying `.env.example`, then set `AUTH_SECRET` and `CRON_SECRET` to long
   random strings (32 characters or more). Set `ENABLE_DEMO=true` to try the sample pharmacy.
   This prints a secret:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

3. Start the database in its own terminal and leave it running:

   ```bash
   npm run db
   ```

   It listens only on your computer, on port 54329, keeps its data in `.pg-data/` and creates the
   tables. To use a Neon database instead, skip this step and set `DATABASE_URL` in `.env.local`
   (see [docs/DEPLOY.md](docs/DEPLOY.md), step 1).

4. Start the app in a second terminal:

   ```bash
   npm run dev
   ```

5. Open <http://localhost:3000>. Create a workspace, or use **Try the demo** on the sign-in page.

## Tests and checks

The integration tests use the local database `meditrack_test`, so keep `npm run db` running. They
empty that database, and refuse to run against one whose name does not end in `_test`.

```bash
npm test
npm run typecheck
npm run lint
```

## The database

The tables are defined in [src/db/schema.ts](src/db/schema.ts). The database itself enforces the
important rules: no batch below zero, no two medicines with the same name in one pharmacy, and no
record pointing into another pharmacy.

After changing the schema, write the migration and apply it:

```bash
npm run db:generate
npm run db:migrate
```

`npm run db` also applies new migrations to the local databases when it starts.

## Environment variables

| Name | Needed | Purpose |
|---|---|---|
| `DATABASE_URL` | in production | PostgreSQL. On Neon, the **pooled** connection string |
| `DATABASE_URL_UNPOOLED` | for migrations on Neon | The direct connection string |
| `AUTH_SECRET` | yes | Signs the login cookie, 32+ characters |
| `CRON_SECRET` | for the daily job | Protects `/api/cron/daily` |
| `ENABLE_DEMO` | no | `true` shows the one-click demo |
| `APP_URL` | in production | The site's address, used in password reset links |
| `RESEND_API_KEY`, `MAIL_FROM` | in production | Email alerts and password reset through resend.com |

Without email settings, a development server prints the reset link in its terminal. A live server
says that reset is not set up.

## Deploy

Follow [docs/DEPLOY.md](docs/DEPLOY.md). In short: a Neon database, a Node.js host such as
Vercel, the settings above with new secrets, and backups. `/api/health` tells you whether the live
site can reach its database.

## Reports

The owner downloads them from **Reports**. CSV keeps all characters and opens in spreadsheet apps.
PDF uses a built-in font that covers Latin characters only, so money is written as `Rs.` and names
in other scripts show as `?`.

## Who can do what

| Action | Owner | Staff |
|---|---|---|
| Sell, view stock, receive stock, see alerts | yes | yes |
| See cost price, money at risk, analytics, reports | yes | no |
| Add or edit suppliers | yes | no |
| Returns and write-offs, team, settings | yes | no |
