# ReviewFlow

ReviewFlow is a local-business review routing app.

Copyright (c) 2026 ReviewFlow Industries. All rights reserved.

It lets an owner:
- register and log in to a tenant-scoped dashboard
- start a paid Stripe checkout for Starter, Growth, or onboarding
- add customers
- send branded review requests by SMS or email
- route happy customers to a public review page
- route unhappy customers to private recovery feedback
- revoke or refresh public feedback links
- view low-rating alerts, delivery health, and setup readiness
- send test deliveries from the dashboard

## Project Layout

- `server.js`: Express app and API routes
- `db.js`: local JSON adapter plus Supabase-ready adapter
- `messenger.js`: SMS, email, and owner alert delivery
- `app.js`: owner dashboard UI logic
- `index.html`: owner dashboard page
- `feedback.html`: customer-facing feedback page
- `feedback.js`: customer feedback UI logic
- `styles.css`: shared styling
- `data/store.json`: local fallback datastore
- `supabase/schema.sql`: database schema for Supabase mode
- `scripts/check-supabase-config.js`: environment readiness checker
- `scripts/check-production-config.js`: production deployment readiness checker
- `SUPABASE_SETUP.md`: focused Supabase activation notes
- `STRIPE_SETUP.md`: focused Stripe activation notes
- `DEPLOYMENT.md`: deployment guide with Render steps
- `render.yaml`: Render Blueprint config

## Local Run

```bash
cd /home/security/reviewflow
npm start
```

Open:
- Owner app: `http://localhost:3000/`
- Customer feedback demo: `http://localhost:3000/feedback?token=northlane-public-req-2`

## Available Scripts

```bash
npm start
npm run dev
npm run check:supabase
npm run check:billing
npm run check:deploy
```

## Demo Login

- Email: `reviewflow26@gmail.com`
- Password: `demo1234`

## Environment

Start from `.env.example`.

Required for real Supabase mode:
- `APP_BASE_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_ANON_KEY`

Optional integrations:
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_STARTER_MONTHLY`
- `STRIPE_PRICE_GROWTH_MONTHLY`
- `STRIPE_PRICE_ONBOARDING`
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_FROM_NUMBER`
- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`
- `OWNER_ALERT_SMS_TO`
- `PUBLIC_REVIEW_TOKEN_HOURS`

## Runtime Modes

### Local mode

The app uses `data/store.json` when any required Supabase variable is missing.

In this mode:
- persistence is file-backed
- auth is local dev auth
- SMS and email use mock delivery unless provider keys are configured

### Supabase mode

The app switches to Supabase automatically when all required Supabase variables are present.

Setup steps:
1. Create a Supabase project.
2. Run `supabase/schema.sql` in the SQL editor.
3. Add the required Supabase values to `.env`.
4. Set `APP_BASE_URL` to the deployed app URL.
5. Restart the server.
6. Run `npm run check:supabase`.

See `SUPABASE_SETUP.md` for the focused checklist.
See `STRIPE_SETUP.md` for the billing checklist.

For hosting, see `DEPLOYMENT.md`. Render can import this repo directly through `render.yaml`.

## Features Implemented

- owner registration and login
- Stripe checkout and billing portal entry points
- tenant-scoped customer CRUD
- review request creation
- public feedback links with token expiry
- token revocation and token refresh
- customer-facing feedback page
- public/private routing based on rating
- low-rating owner alerts
- branded delivery templates
- dashboard delivery health panel
- dashboard setup readiness panel
- dashboard test delivery tool

## Delivery Testing

Use the dashboard `Test delivery` section to send:
- a test customer review request
- a test owner alert

Without real Twilio or Resend credentials, the app returns mock delivery data but still exercises the full message-building path.

## Verification

Useful checks:

```bash
node --check server.js
node --check app.js
node --check billing.js
node --check messenger.js
node --check feedback.js
npm run check:supabase
```

## Current External Blockers

Real hosted activation still requires actual secrets.

Missing required Supabase values by default:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_ANON_KEY`

Real billing requires Stripe credentials and price IDs.
Real delivery also requires Twilio and/or Resend credentials.
