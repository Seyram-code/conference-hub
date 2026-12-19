# ConferHub

A conference & event listing site for organisers, with a public site,
an admin portal, and Stripe-powered registration payments.

## What's included

- **Public site** — homepage listing all upcoming conferences (dates, venue,
  topics, fee), plus a detail page for each with a "Register & pay" flow.
- **Admin portal** (`/admin`) — password-protected. Post, edit, and delete
  conferences, and see a live count of paid registrations per event.
- **Stripe Checkout** — registration fees are collected via Stripe's hosted
  Checkout page (redirect flow), so card details never touch your server.
- **Data storage** — MySQL stores conferences, registrations, and homepage
  hero slides, as well as admin-uploaded images. Existing JSON data is
  imported the first time the database tables are empty; uploaded images
  remain available across application deployments.
- **Homepage slideshow** — a full-screen, responsive photo slideshow with
  admin-managed images, captions, and focal points.

## 1. Install and create the MySQL database

```bash
npm install
```

Create a MySQL database named `conference_hub` and a database user with access
to it. Set `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, and
`MYSQL_PASSWORD` in `.env` (see `.env.example`). Keep database credentials
private and never commit them.

For local development, `.env.mysql.local` is also supported and takes
precedence for MySQL settings; it is git-ignored.

On Hostinger, the built-in MySQL connection provides `DB_HOST`, `DB_PORT`,
`DB_NAME`, `DB_USER`, and `DB_PASSWORD`; the app accepts these names as well.

On first startup, the app creates its tables and imports existing conference
and registration data from the JSON files if the corresponding tables are
empty. The JSON files are not used for ongoing reads or writes after migration.

## 2. Configure environment variables

```bash
cp .env.example .env
```

Then open `.env` and fill in:

- `ADMIN_USERNAME` / `ADMIN_PASSWORD` — login for `/admin`. Pick a strong password.
- `SESSION_SECRET` — any long random string (e.g. `openssl rand -hex 32`).
- `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` — from your
  [Stripe Dashboard → API keys](https://dashboard.stripe.com/apikeys).
  Use your **test** keys (`sk_test_...`) while you're setting things up,
  and only switch to **live** keys (`sk_live_...`) once you're ready to
  take real payments.
- `STRIPE_ACCOUNT_ID` — optional, but required if you are using a
  Stripe Connect account or connected account for payouts.
- `STRIPE_WEBHOOK_SECRET` — see step 4 below.

**Never commit `.env` or paste your secret key anywhere public** (chat,
email, GitHub, screenshots). Anyone with your secret key can move money
through your Stripe account. If a key is ever exposed, roll it immediately
in the Stripe Dashboard.

## 3. Run it locally

```bash
npm start
```

Visit `http://localhost:3000` for the public site and
`http://localhost:3000/admin` for the admin portal.

## 4. Wire up the Stripe webhook (records paid registrations)

The webhook is what marks a registration as paid and logs it to MySQL.
Without it, Stripe will still take payment, but
your admin dashboard's registration counts won't update.

**While developing locally**, use the Stripe CLI:

```bash
stripe listen --forward-to localhost:3000/webhook/stripe
```

It will print a `whsec_...` value — put that in `STRIPE_WEBHOOK_SECRET`.

**Once deployed**, go to Stripe Dashboard → Developers → Webhooks → Add
endpoint, set the URL to `https://yourdomain.com/webhook/stripe`, subscribe
to the `checkout.session.completed` event, and copy the signing secret it
gives you into `STRIPE_WEBHOOK_SECRET` on your server.

## 5. Deploying

This is a standard Node/Express app, so it runs on Render, Railway, Fly.io,
a VPS, or similar. General steps:

1. Push this project to a Git repository (make sure `.env` is in
   `.gitignore` — it already is).
2. Create a new web service pointing at the repo, with start command
   `npm start`.
3. Set all the same environment variables from `.env` in your host's
   dashboard (not in the code).
4. Set `BASE_URL` to your real domain (e.g. `https://conferhub.com`) —
   Stripe redirects back here after payment.
5. Set `NODE_ENV=production`.
6. Point the Stripe webhook (step 4 above) at your live domain.

## Managing conferences

Go to `/admin`, log in, and use **Post a new conference** / **Edit** /
**Delete**. Every field (dates, venue, topics, fee) is editable there — no
code changes needed for day-to-day updates.

## Homepage slideshow

The slideshow defaults are an editable array in `data/hero-slides.js`. Put
image assets in the project-level `images/` folder and reference them with
`/images/filename.jpg`. The first entry is the Toronto background. Each slide
defines a unique numeric ID, image path, alternative text, location caption,
and desktop/mobile focal points in `X% Y%` format. New IDs are added to MySQL
on startup.

Admins can replace a slide image and edit its caption, alternative text, and
focal points from the **Hero slideshow** section in `/admin`. Admin-saved
slides take precedence over their defaults in the configuration array.

## Project structure

```
server.js              Express app, session config, Stripe webhook
routes/public.js        Homepage, conference detail, checkout, success/cancel
routes/admin.js         Login, dashboard, create/edit/delete conferences
data/store.js           MySQL data access and initial JSON import
data/hero-slides.js     Editable homepage slideshow defaults
images/                 Local source images served at /images/
views/                  EJS templates for every page
public/css/style.css    Site styling
public/js/hero-slideshow.js  Reusable slideshow behaviour
```
