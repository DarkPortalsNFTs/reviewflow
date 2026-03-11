# Deployment Guide

This app is ready to deploy as a single Node web service.

## Recommended Production Shape

- Web app and API served by the same Node process
- Supabase for database mode
- Resend and/or Twilio for live outbound delivery
- Stripe for subscriptions and onboarding checkout
- HTTPS domain set as `APP_BASE_URL`

## Required Environment Variables

These must be set in production:

- `APP_BASE_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_ANON_KEY`

Recommended for live delivery:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_STARTER_MONTHLY`
- `STRIPE_PRICE_GROWTH_MONTHLY`
- `STRIPE_PRICE_ONBOARDING`
- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_FROM_NUMBER`
- `OWNER_ALERT_SMS_TO`
- `PUBLIC_REVIEW_TOKEN_HOURS`

## Pre-Deploy Checks

Run these locally before deploying:

```bash
cd /home/security/reviewflow
npm run check:billing
npm run check:supabase
npm run check:deploy
node --check server.js
node --check app.js
```

## Docker Deployment

Build locally:

```bash
cd /home/security/reviewflow
docker build -t reviewflow .
```

Run locally with env file:

```bash
docker run --rm -p 3000:3000 --env-file .env reviewflow
```

## Generic Host Setup

Any host that can run a Node web service or Docker container will work.

Required runtime settings:

- start command: `npm start` or container `CMD`
- port: use the platform-provided `PORT`
- health check path: `/api/health`

## Render Setup

This repo includes [render.yaml](/home/security/reviewflow/render.yaml) so you can deploy it as a Render Blueprint.

1. Push `reviewflow` to a Git repo Render can access.
2. In Render, choose `New` -> `Blueprint`.
3. Point Render at the repo and let it detect `render.yaml`.
4. Keep the Docker runtime and health check path `/api/health`.
5. Fill all `sync: false` env vars in the Render dashboard before the first deploy.
6. After Render assigns the service URL, set `APP_BASE_URL` to that `https://...` value or to your custom domain.
7. In Stripe, point a webhook endpoint at `/api/webhooks/stripe`.

Required env vars on Render:

- `APP_BASE_URL`
- `SESSION_SECRET`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_ANON_KEY`

Recommended for live billing and delivery:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_STARTER_MONTHLY`
- `STRIPE_PRICE_GROWTH_MONTHLY`
- `STRIPE_PRICE_ONBOARDING`
- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_FROM_NUMBER`
- `OWNER_ALERT_SMS_TO`

## Generic Docker Host Setup

If your host supports Docker but not Render Blueprints:

1. Point the service at this folder
2. Use the included `Dockerfile`
3. Set the environment variables listed above
4. Set the health check path to `/api/health`
5. Set your production domain and update `APP_BASE_URL`

## Supabase Production Activation

1. Create the Supabase project
2. Run `supabase/schema.sql`
3. Add the four required production env vars
4. Restart the service
5. Confirm `/api/config` reports:
   - `DB: supabase`
   - `Supabase: ready`

## After Deploy

1. Register a real business account
2. Test login and owner dashboard
3. Test a real public feedback link
4. Test SMS and email delivery providers
5. Test a low-rating private recovery alert
6. Replace demo credentials in store review notes if you use the mobile app listing
7. Add a Stripe webhook endpoint pointing at `/api/webhooks/stripe`

## Not Done Automatically

This guide prepares the app for deployment, but does not create:

- the hosting account
- the production domain
- the Supabase project
- the Twilio account setup
- the Resend account setup
