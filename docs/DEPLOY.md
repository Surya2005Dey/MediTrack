# Putting MediTrack online

You create the accounts below yourself. Never put real secrets in the project files; type them into
the host's settings.

Prices and limits of outside services change. The notes here were checked on 25 December 2026.

## Decide first

| Choice | For trying it out | For a real pharmacy |
|---|---|---|
| Host | Vercel Hobby (free, **non-commercial use only**) | Vercel Pro, or another Node.js host |
| Database | Neon free plan (1 GB a project) | A paid Neon plan and your own backup copies |
| Email | Resend free (100 a day) | Resend, with your own domain |

## 1. Database (Neon)

1. Sign in at <https://neon.com> and create a project called `meditrack`. Neon has no region in
   India; choose **AWS Asia Pacific (Singapore)** for users there.
2. Press **Connect** and copy two connection strings: one with **connection pooling** on (its
   address contains `-pooler`) and one with it off.
3. Put them in `.env.local` in the project folder:

   ```text
   DATABASE_URL=the pooled string
   DATABASE_URL_UNPOOLED=the direct string
   ```

4. Create the tables:

   ```powershell
   npm run db:migrate
   ```

With the Neon command line tool, the project can be created like this instead:

```powershell
neon login
```

```powershell
neon projects create --name meditrack --region-id aws-ap-southeast-1
```

While `.env.local` points at your live database, `npm run dev` on your computer changes live data.
To go back, put the local address in `DATABASE_URL` (it is in `.env.example`) and **empty
`DATABASE_URL_UNPOOLED`**.

On the free plan the database sleeps after 5 minutes without use, so the first page after a quiet
spell takes a little longer.

## 2. Email (Resend)

Needed for "Forgot password" and for alert emails.

1. Create an account at <https://resend.com> and **verify a domain you own**. Without one, Resend
   only delivers to your own address, so your users would get nothing.
2. Create an API key.
3. Choose a sender on that domain, for example `MediTrack <alerts@your-domain.com>`.

## 3. Secrets

Run this twice, once for `AUTH_SECRET` and once for `CRON_SECRET`. Do not reuse the local ones.

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 4. Settings on the host

| Name | Value |
|---|---|
| `DATABASE_URL` | The **pooled** connection string from step 1 |
| `AUTH_SECRET` | First secret |
| `CRON_SECRET` | Second secret |
| `APP_URL` | The site's address, such as `https://your-domain.com` |
| `CLIENT_IP_HEADER` | Not needed on Vercel. Elsewhere, see 5b |
| `RESEND_API_KEY` | From step 2 |
| `MAIL_FROM` | From step 2 |
| `ENABLE_DEMO` | `false` for real use |

`APP_URL` is where reset emails point. **Copy it from your host; do not type it from memory.** A
wrong address that belongs to someone else would receive your users' reset links and could take
over their accounts. It must start with `https://`.

## 5a. Vercel

`vercel.json` already sets the Singapore region (next to the database) and the daily alert job (02:30 UTC, 8:00 in India; on
the free plan it can start any time within that hour). `.vercelignore` keeps your local secrets and
local database from being uploaded.
When a new version changes the tables, run `npm run db:migrate` before you publish it.

```powershell
npx vercel login
```

```powershell
npx vercel
```

Add the settings from step 4 under **Project → Settings → Environment Variables**, choosing the
**Production** environment only, so that preview builds cannot reach your live data. With
`.env.local` holding your live `DATABASE_URL`, this sets it and two new secrets for you (needs the
Vercel command line tool, `npm i -g vercel`):

```powershell
node scripts/vercel-env.mjs
```

A project connected to GitHub publishes itself on every push to `main`. Otherwise publish with:

```powershell
npx vercel --prod
```

After the first publish you know the address. Set `APP_URL` to it and publish once more.

## 5b. Another host

Needs Node.js 22.9 or newer and HTTPS (the sign-in cookie is only sent over HTTPS). Run
`npm run db:migrate` once, and again after any update that changes the tables.

If a proxy in front of the app sets the visitor's address in a header and overwrites whatever the
visitor sent (often `x-real-ip`), put that header's name in `CLIENT_IP_HEADER`. The attempt limits
then work per address as well as per email. Leave it empty if you are not sure.

```powershell
npm ci
```

```powershell
npm run build
```

```powershell
npm start
```

Call the daily job once a day with your scheduler:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://your-domain.com/api/cron/daily
```

## 6. Check the live site

1. Open `/api/health`. It should show `{"ok":true}`. If it shows `false`, the host's log says why.
2. Create a pharmacy, add a medicine, receive stock and make one sale.
3. Sign out, use **Forgot password?** and open the link from your email.
4. Download one CSV and one PDF report.
5. Run the daily job once from the host (Vercel: **Project → Settings → Cron Jobs → Run**).

## 7. Backups

The Neon free plan can rewind the database only about 6 hours, and it makes no scheduled backups.
Keep your own copies with `pg_dump`, which comes with the
[PostgreSQL tools](https://www.postgresql.org/download/) (version 18 or newer):

```powershell
New-Item -ItemType Directory -Force "$HOME\meditrack-backups"
```

```powershell
pg_dump "YOUR_DIRECT_CONNECTION_STRING" --format=custom --file "$HOME\meditrack-backups\$(Get-Date -Format yyyy-MM-dd).dump"
```

That writes outside the project on purpose: a copy inside the project folder could be uploaded with
your code. The backup contains customer and staff details and password hashes. Keep it somewhere
private, and test restoring it (`pg_restore`) before you rely on it.

## Know before you invite people

- Anyone who reaches the site can create a pharmacy. Email addresses are not verified at sign-up,
  so someone could register another person's email first. If a user is told their email is already
  registered and they did not sign up, do not let them reset into that workspace; remove it.
- The sign-up page says when an email is already registered.
- Signing out clears the sign-in on that browser. A stolen copy would keep working for up to 7 days,
  until the password is changed.
- Bills can hold customer names. Check what privacy rules apply to you.
