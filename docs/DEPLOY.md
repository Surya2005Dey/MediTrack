# Putting MediTrack online

You create the accounts below yourself. Never put real secrets in the project files; type them into
the host's settings.

Prices and limits of outside services change. The notes here were checked on 24 December 2026.

## Decide first

| Choice | For trying it out | For a real pharmacy |
|---|---|---|
| Host | Vercel Hobby (free, **non-commercial use only**) | Vercel Pro, or another Node.js host |
| Database | MongoDB Atlas free cluster (0.5 GB) | A paid Atlas cluster with backups |
| Email | Resend free (100 a day) | Resend, with your own domain |

## 1. Database (MongoDB Atlas)

1. Create a cluster at <https://www.mongodb.com/atlas>, in the Mumbai region if your pharmacies are
   in India.
2. Under **Database Access**, add a user with a long generated password and read/write rights.
3. Under **Network Access**, allow the host to connect. Vercel's addresses change, so it needs
   `0.0.0.0/0` (anywhere); the password is then what protects the data, so keep it long and private.
4. Copy the connection string and add the database name `meditrack` before the `?`:

   ```text
   mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/meditrack?retryWrites=true&w=majority
   ```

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
| `MONGODB_URI` | The connection string from step 1 |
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

`vercel.json` already sets the Mumbai region and the daily alert job (02:30 UTC, 8:00 in India; on
the free plan it can start any time within that hour). `.vercelignore` keeps your local secrets and
local database from being uploaded.

```powershell
npx vercel login
```

```powershell
npx vercel
```

Add the settings from step 4 under **Project → Settings → Environment Variables**, choosing the
**Production** environment only, so that preview builds cannot reach your live data. Then publish:

```powershell
npx vercel --prod
```

After the first publish you know the address. Set `APP_URL` to it and publish once more.

## 5b. Another host

Needs Node.js 22 or newer and HTTPS (the sign-in cookie is only sent over HTTPS).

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

Atlas free clusters have no standard backups. Either use a paid cluster with backups turned on, or
copy the data yourself on a schedule with
[MongoDB Database Tools](https://www.mongodb.com/try/download/database-tools):

```powershell
mongodump --uri "YOUR_CONNECTION_STRING" --out "$HOME\meditrack-backups\$(Get-Date -Format yyyy-MM-dd)"
```

That writes outside the project on purpose: a copy inside the project folder could be uploaded with
your code. The backup contains customer and staff details and password hashes. Keep it somewhere
private, and test restoring it before you rely on it.

## Know before you invite people

- Anyone who reaches the site can create a pharmacy. Email addresses are not verified at sign-up,
  so someone could register another person's email first. If a user is told their email is already
  registered and they did not sign up, do not let them reset into that workspace; remove it.
- The sign-up page says when an email is already registered.
- Signing out clears the sign-in on that browser. A stolen copy would keep working for up to 7 days,
  until the password is changed.
- Bills can hold customer names. Check what privacy rules apply to you.
