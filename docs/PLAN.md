# MediTrack: idea and build plan

## The problem

A small pharmacy loses money in three ways:

1. **Expiry**: stock is bought, sits on the shelf, expires, and is written off.
2. **Stock-outs**: a fast seller runs out, the customer goes elsewhere and may not come back.
3. **Over-buying**: cash is locked in stock that moves slowly (which then expires, see 1).

Manual registers and simple billing software record these losses *after* they happen.

## The better idea: an inventory system that tells you what to do, in money

A plain expiry alert ("this batch expires in 60 days") is weak. It does not say whether that is a
problem. 500 tablets selling 20 a day will be gone in 25 days. The same batch selling 1 a day will
leave 440 tablets to be thrown away, and you want to know that **today**, while the supplier can
still take it back.

MediTrack combines **sales speed + batch expiry + supplier return window**:

| Feature | What it answers |
|---|---|
| **Money at Risk** | How many rupees of stock will expire unsold at the current selling speed? |
| **Action Center** | What should I do today? Return this, sell that first, reorder this, stop buying that. |
| **Return-window deadlines** | "Return batch B12 to Apex Distributors in 6 days or lose ₹4,300." |
| **Smart reorder** | How much to order: covers supplier lead time + cover days, ignores stock that will expire first. |
| **FEFO counter** | The sale screen picks the earliest-expiry batch automatically and refuses expired stock. |
| **Batch recall trace** | A batch is recalled: how much is left, and which bills sold it? |

### How it solves the real problem

- Expiry loss goes down because the warning arrives while a return or faster sale is still possible.
- Stock-outs go down because reorder points come from real sales, not memory.
- Over-buying goes down because the suggested quantity is capped by what will actually sell.
- Trust goes up: every unit is traceable from supplier invoice to customer bill.

### Deliberately left out (and why)

- **Selling surplus to other pharmacies**: tempting, but moving drugs between retail pharmacies can
  need a wholesale licence (for example under India's drug rules). Check the law before building it.
- **Patient records and prescriptions**: sensitive health data; not needed to manage stock.
- **Barcode / GS1 scanning, GST invoicing, offline mode**: good version-2 items.

## Approach

1. Money and safety rules first (stock engine, tenant isolation), screens second.
2. Numbers are explainable: forecasting is a simple moving average, shown to the user, not a black box.
3. The dashboard is always computed live, so it is correct even if the daily job did not run.
4. The daily job only *notifies*.

## Architecture

- **Next.js 16** (App Router, Server Components, Server Actions), TypeScript, Tailwind 4
- **PostgreSQL** (Neon online) with Drizzle. Sales and purchases use transactions and row locks, and the
  database enforces stock limits and pharmacy boundaries (locally `npm run db` starts it on port 54329)
- **Auth**: bcrypt password hashes, signed JWT in an httpOnly cookie, user re-checked on every request
- **Recharts** for charts, **jsPDF** for PDF, hand-written CSV
- **Daily job**: `GET /api/cron/daily` protected by `CRON_SECRET`

### Data model

Every row outside `Pharmacy` carries `pharmacyId`, and foreign keys include it, so a row cannot point
into another pharmacy. Bill and delivery lines are tables of their own.

- `Pharmacy` name, currency, alert and cover days
- `User` name, email, passwordHash, role (`owner` | `staff`), active
- `Supplier` name, contact, leadTimeDays, returnWindowDays (return must be made this many days before expiry)
- `Medicine` name, generic, form, unit, shelf, reorderLevel
- `Batch` medicineId, supplierId, batchNo, expiryDate, quantity, costPrice, sellPrice
- `Purchase` / `Sale` / `Adjustment` (returns and write-offs) with batch-level lines
- `Notification` unique `key` per pharmacy, so the daily job never duplicates

Money is stored as integer paise (cents). Dates of expiry are stored as UTC midnight.

### Tenant isolation

`pharmacyId` comes **only** from the signed session, never from a form or URL. Every query includes it.
Automated tests try to read and sell another pharmacy's stock.

### No double selling (atomic updates)

A sale locks the batches it needs (`for update`) inside a transaction, then reduces each one only
while `quantity >= n`. A second sale waits and sees what is left. If two counters sell the last units
at the same moment, one succeeds and the other gets "not enough stock". A test fires many sales at once.

### Roles

| Action | Owner | Staff |
|---|---|---|
| Sell, view stock, receive stock, see alerts | yes | yes |
| See cost price, money at risk, analytics, reports | yes | no |
| Suppliers: add or edit | yes | no |
| Returns and write-offs, team, settings | yes | no |

## Build order

1. Foundation: models, auth, tenant rules, stock engine, UI kit, demo data
2. Inventory, purchases, suppliers
3. Sales counter, bill history, batch recall
4. Dashboard, action center, charts, alerts, daily job
5. Reports, team, settings, landing page
6. Tests, review, production build

## Version 2 ideas

Barcode scanning, WhatsApp alerts, GST invoices, seasonal forecasting, multiple branches, offline counter.
