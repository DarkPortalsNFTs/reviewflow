# Stripe Setup

Use this checklist to activate paid plans for ReviewFlow.

## 1. Create products and prices in Stripe

Create these prices in Stripe test mode first:

- `ReviewFlow Starter`
  - recurring monthly price: `GBP 49`
  - save its `price_...` value into `STRIPE_PRICE_STARTER_MONTHLY`
- `ReviewFlow Growth`
  - recurring monthly price: `GBP 99`
  - save its `price_...` value into `STRIPE_PRICE_GROWTH_MONTHLY`
- `ReviewFlow Onboarding`
  - one-time price: `GBP 149`
  - save its `price_...` value into `STRIPE_PRICE_ONBOARDING`

After testing, create matching live-mode prices and update production env vars.

## 2. Add Stripe environment variables

Set these in Render or your host:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_STARTER_MONTHLY`
- `STRIPE_PRICE_GROWTH_MONTHLY`
- `STRIPE_PRICE_ONBOARDING`

Also make sure `APP_BASE_URL` points at your live HTTPS domain.

## 3. Create the Stripe webhook

Create a Stripe webhook endpoint that sends events to:

`https://<your-domain>/api/webhooks/stripe`

Subscribe it to:

- `checkout.session.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`

Copy the endpoint signing secret into `STRIPE_WEBHOOK_SECRET`.

## 4. Configure the billing portal

- enable the Stripe customer portal in your Stripe dashboard
- confirm subscriptions can be managed from the hosted portal
- keep `APP_BASE_URL` set to your live HTTPS domain

## 5. Redeploy and validate

Run:

```bash
npm run check:billing
npm run check:deploy
```

Then verify:

1. Sign in to the app.
2. Click `Start with Starter` or `Choose Growth`.
3. Complete checkout with a Stripe test card.
4. Return to the dashboard and confirm billing status updates.
5. Open `Manage billing` and confirm the Stripe billing portal opens.
