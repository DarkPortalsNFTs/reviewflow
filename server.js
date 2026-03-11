require("dotenv").config();

const cors = require("cors");
const express = require("express");
const path = require("path");
const { createDatabase } = require("./db");
const { createMessenger } = require("./messenger");
const { createBilling, mapSubscriptionToBilling } = require("./billing");

const app = express();
const port = process.env.PORT || 3000;
const host = process.env.HOST || "0.0.0.0";
const rootDir = __dirname;
const db = createDatabase();
const messenger = createMessenger();
const billing = createBilling();
const demoAccount = {
  businessName: process.env.DEMO_BUSINESS_NAME || "North Lane Studio",
  niche: process.env.DEMO_NICHE || "Barbershop",
  googleReviewUrl: process.env.DEMO_GOOGLE_REVIEW_URL || "https://g.page/r/your-google-review-link",
  fullName: process.env.DEMO_FULL_NAME || "North Lane Owner",
  email: process.env.DEMO_EMAIL || "reviewflow26@gmail.com",
  password: process.env.DEMO_PASSWORD || "demo1234",
};
const allowedOrigins = new Set(
  [
    process.env.APP_BASE_URL,
    "http://localhost:19006",
    "http://127.0.0.1:19006",
    "http://localhost:8081",
    "http://127.0.0.1:8081",
    "http://localhost:8082",
    "http://127.0.0.1:8082",
  ].filter(Boolean)
);

app.set("trust proxy", 1);
app.post("/api/webhooks/stripe", express.raw({ type: "application/json" }), handleStripeWebhook);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origin not allowed by CORS"));
    },
  })
);
app.use(express.json());
app.use(express.static(rootDir));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, app: "reviewflow-mvp", databaseMode: db.mode });
});

app.get("/api/config", (_req, res) => {
  const requiredEnv = ["APP_BASE_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY"];
  const missingRequiredEnv = requiredEnv.filter((key) => !process.env[key]);
  res.json({
    databaseMode: db.mode,
    authMode: db.mode === "supabase" ? "supabase-auth" : "local-dev",
    tokenHours: Number(process.env.PUBLIC_REVIEW_TOKEN_HOURS || 72),
    smsEnabled: Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_FROM_NUMBER
    ),
    emailEnabled: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL),
    ownerAlertSmsEnabled: Boolean(process.env.OWNER_ALERT_SMS_TO),
    supabaseConfigured: Boolean(
      process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_ANON_KEY
    ),
    billing: billing.getPublicConfig(),
    missingRequiredEnv,
  });
});

app.post("/api/auth/register", async (req, res) => {
  const { businessName, niche, googleReviewUrl, fullName, email, password } = req.body || {};
  if (!businessName || !niche || !googleReviewUrl || !fullName || !email || !password) {
    return res.status(400).json({
      error: "businessName, niche, googleReviewUrl, fullName, email, and password are required",
    });
  }

  try {
    const normalizedGoogleReviewUrl = normalizePublicHttpUrl(String(googleReviewUrl));
    if (!normalizedGoogleReviewUrl) {
      return res.status(400).json({ error: "googleReviewUrl must be a valid http or https URL" });
    }

    const payload = await db.registerOwner({
      businessName: String(businessName),
      niche: String(niche),
      googleReviewUrl: normalizedGoogleReviewUrl,
      fullName: String(fullName),
      email: String(email),
      password: String(password),
    });
    return res.status(201).json(payload);
  } catch (error) {
    if (error.message === "user_exists") {
      return res.status(409).json({ error: "A user with that email already exists" });
    }
    return res.status(500).json({ error: error.message || "Registration failed" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: "email and password are required" });
  }

  try {
    const payload = await db.loginOwner({
      email: String(email),
      password: String(password),
    });
    return res.json(payload);
  } catch (error) {
    if (error.message === "invalid_credentials") {
      return res.status(401).json({ error: "Invalid credentials" });
    }
    return res.status(500).json({ error: error.message || "Login failed" });
  }
});

app.post("/api/auth/demo", async (_req, res) => {
  try {
    const payload = await getOrCreateDemoAccount();
    return res.json(payload);
  } catch (error) {
    if (error.message === "invalid_credentials") {
      return res.status(404).json({ error: "Demo account is not available in this environment" });
    }
    return res.status(500).json({ error: error.message || "Demo login failed" });
  }
});

app.post("/api/auth/logout", requireAuth, async (req, res) => {
  await db.revokeOwnerSession(req.accessToken);
  res.status(204).end();
});

app.get("/api/auth/me", requireAuth, async (req, res) => {
  res.json(req.ownerSession);
});

app.get("/api/bootstrap", requireAuth, async (req, res) => {
  try {
    const payload = await db.getBootstrap(req.ownerSession.business.id);
    res.json(payload);
  } catch (error) {
    res.status(500).json({ error: error.message || "Unable to load bootstrap data" });
  }
});

app.post("/api/customers", requireAuth, async (req, res) => {
  const { name, channel, contact, service } = req.body || {};
  if (!name || !channel || !contact || !service) {
    return res.status(400).json({ error: "name, channel, contact, and service are required" });
  }

  try {
    const customer = await db.createCustomer(req.ownerSession.business.id, {
      name: String(name),
      channel: String(channel),
      contact: String(contact),
      service: String(service),
    });

    return res.status(201).json({ customer });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Unable to create customer" });
  }
});

app.post("/api/review-requests", requireAuth, async (req, res) => {
  const { customerId, message } = req.body || {};
  if (!customerId || !message) {
    return res.status(400).json({ error: "customerId and message are required" });
  }

  try {
    const bootstrap = await db.getBootstrap(req.ownerSession.business.id);
    const customer = bootstrap.customers.find((entry) => entry.id === String(customerId));
    if (!customer) {
      return res.status(404).json({ error: "customer not found" });
    }

    const reviewRequest = await db.createReviewRequest(req.ownerSession.business.id, {
      customerId: String(customerId),
      message: String(message),
      deliveryStatus: "queued",
      deliveryError: null,
      deliveryExternalId: null,
    });

    const publicReviewUrl = `${process.env.APP_BASE_URL || "http://localhost:3000"}/feedback?token=${encodeURIComponent(reviewRequest.publicToken)}`;

    const delivery = await messenger.sendReviewRequest({
      customer,
      business: bootstrap.business,
      requestPath: `/feedback?token=${encodeURIComponent(reviewRequest.publicToken)}`,
      message: String(message),
    });

    const persistedReviewRequest = await db.updateReviewRequestDelivery(reviewRequest.id, delivery);

    return res.status(201).json({ reviewRequest: persistedReviewRequest, publicReviewUrl });
  } catch (error) {
    if (error.message === "customer_not_found") {
      return res.status(404).json({ error: "customer not found" });
    }
    return res.status(500).json({ error: error.message || "Unable to create review request" });
  }
});

app.post("/api/review-requests/:id/revoke", requireAuth, async (req, res) => {
  try {
    const reviewRequest = await db.revokePublicReviewRequest(req.ownerSession.business.id, String(req.params.id));
    return res.json({ reviewRequest });
  } catch (error) {
    if (error.message === "request_not_found") {
      return res.status(404).json({ error: "review request not found" });
    }
    return res.status(500).json({ error: error.message || "Unable to revoke review request" });
  }
});

app.post("/api/review-requests/:id/refresh-token", requireAuth, async (req, res) => {
  try {
    const reviewRequest = await db.refreshPublicReviewToken(req.ownerSession.business.id, String(req.params.id));
    const publicReviewUrl = `${process.env.APP_BASE_URL || "http://localhost:3000"}/feedback?token=${encodeURIComponent(reviewRequest.publicToken)}`;
    return res.json({ reviewRequest, publicReviewUrl });
  } catch (error) {
    if (error.message === "request_not_found") {
      return res.status(404).json({ error: "review request not found" });
    }
    return res.status(500).json({ error: error.message || "Unable to refresh review link" });
  }
});

app.post("/api/test-delivery", requireAuth, async (req, res) => {
  const { channel, target, mode } = req.body || {};
  if (!channel || !target || !mode) {
    return res.status(400).json({ error: "channel, target, and mode are required" });
  }
  if (!["sms", "email"].includes(channel)) {
    return res.status(400).json({ error: "channel must be sms or email" });
  }
  if (!["review_request", "owner_alert"].includes(mode)) {
    return res.status(400).json({ error: "mode must be review_request or owner_alert" });
  }

  try {
    const bootstrap = await db.getBootstrap(req.ownerSession.business.id);
    const business = bootstrap.business;
    const owner = req.ownerSession.user;

    if (mode === "review_request") {
      const delivery = await messenger.sendReviewRequest({
        customer: {
          id: "test_customer",
          name: "Test Customer",
          channel,
          contact: String(target).trim(),
          service: "Consultation",
        },
        business,
        requestPath: "/feedback?token=test-link",
        message: "Thanks for trying ReviewFlow. This is a branded test message.",
      });

      return res.json({
        mode,
        channel,
        target,
        delivery,
      });
    }

    const deliveries = await messenger.sendOwnerAlert({
      business,
      owner: channel === "email" ? { ...owner, email: String(target).trim() } : owner,
      customer: {
        id: "test_customer",
        name: "Test Customer",
        channel: "email",
        contact: "test@example.com",
        service: "Consultation",
      },
      reviewRequest: { id: "req_test_alert" },
      rating: 2,
      feedback: "This is a test low-rating alert from the dashboard.",
    });

    return res.json({
      mode,
      channel,
      target,
      deliveries,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Unable to send test message" });
  }
});

app.get("/api/billing/status", requireAuth, async (req, res) => {
  res.json({
    billing: req.ownerSession.business.billing || {
      billingCustomerId: null,
      billingSubscriptionId: null,
      billingEmail: req.ownerSession.user.email,
      subscriptionStatus: "inactive",
      subscriptionPlan: null,
      subscriptionCurrentPeriodEnd: null,
      trialStartedAt: null,
    },
  });
});

app.post("/api/billing/checkout-session", requireAuth, async (req, res) => {
  const { plan } = req.body || {};
  if (!plan) {
    return res.status(400).json({ error: "plan is required" });
  }

  try {
    const session = await billing.createCheckoutSession({
      planCode: String(plan),
      business: req.ownerSession.business,
      owner: req.ownerSession.user,
    });
    return res.status(201).json({ checkoutUrl: session.url, sessionId: session.id });
  } catch (error) {
    if (error.message === "billing_not_configured" || error.message === "plan_not_configured") {
      return res.status(400).json({ error: "Stripe billing is not fully configured for that plan" });
    }
    return res.status(500).json({ error: error.message || "Unable to start checkout" });
  }
});

app.post("/api/billing/start-trial", requireAuth, async (req, res) => {
  try {
    const business = req.ownerSession.business;
    const existingBilling = business.billing || {};
    const now = Date.now();
    const existingTrialStartedAt = existingBilling.trialStartedAt ? new Date(existingBilling.trialStartedAt).getTime() : null;
    const existingTrialEndsAt = existingBilling.subscriptionCurrentPeriodEnd
      ? new Date(existingBilling.subscriptionCurrentPeriodEnd).getTime()
      : null;
    const hasPaidPlan =
      Boolean(existingBilling.billingSubscriptionId) ||
      (existingBilling.subscriptionStatus &&
        existingBilling.subscriptionStatus !== "inactive" &&
        existingBilling.subscriptionStatus !== "trialing");

    if (hasPaidPlan) {
      return res.status(409).json({ error: "This business already has billing or a paid plan linked" });
    }

    if (existingTrialStartedAt) {
      if (existingBilling.subscriptionStatus === "trialing" && existingTrialEndsAt && existingTrialEndsAt > now) {
        return res.status(409).json({ error: "Your 14-day free trial is already active" });
      }
      return res.status(409).json({ error: "This business has already used its free trial" });
    }

    const trialStartedAt = new Date().toISOString();
    const trialEndsAt = new Date(now + 14 * 24 * 60 * 60 * 1000).toISOString();

    const updatedBusiness = await db.updateBusinessBilling(business.id, {
      billingCustomerId: existingBilling.billingCustomerId || null,
      billingSubscriptionId: existingBilling.billingSubscriptionId || null,
      billingEmail: existingBilling.billingEmail || req.ownerSession.user.email,
      subscriptionStatus: "trialing",
      subscriptionPlan: "starter_trial",
      subscriptionCurrentPeriodEnd: trialEndsAt,
      trialStartedAt,
    });

    return res.status(201).json({ billing: updatedBusiness.billing });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Unable to start free trial" });
  }
});

app.post("/api/billing/portal-session", requireAuth, async (req, res) => {
  try {
    const session = await billing.createPortalSession({
      customerId: req.ownerSession.business.billing?.billingCustomerId,
      subscriptionId: req.ownerSession.business.billing?.billingSubscriptionId,
    });
    return res.status(201).json({ portalUrl: session.url });
  } catch (error) {
    if (error.message === "billing_not_configured") {
      return res.status(400).json({ error: "Stripe billing is not configured" });
    }
    if (error.message === "customer_not_found") {
      return res.status(400).json({ error: "No Stripe customer is linked to this business yet" });
    }
    return res.status(500).json({ error: error.message || "Unable to open Stripe billing portal" });
  }
});

app.get("/api/public/review-requests/:token", async (req, res) => {
  try {
    const payload = await db.getPublicReviewRequest(String(req.params.token));
    if (!payload) {
      return res.status(404).json({ error: "Review request not found" });
    }
    return res.json(payload);
  } catch (error) {
    if (error.message === "request_expired") {
      return res.status(410).json({ error: "This review link has expired" });
    }
    if (error.message === "request_revoked") {
      return res.status(410).json({ error: "This review link has been revoked" });
    }
    return res.status(500).json({ error: error.message || "Unable to load public review request" });
  }
});

app.post("/api/public/feedback", async (req, res) => {
  const { token, rating, feedback } = req.body || {};
  if (!token || !Number.isInteger(rating)) {
    return res.status(400).json({ error: "token and integer rating are required" });
  }
  if (rating < 1 || rating > 5) {
    return res.status(400).json({ error: "rating must be between 1 and 5" });
  }

  try {
    const payload = await db.submitFeedbackByPublicToken(String(token), {
      rating,
      feedback: String(feedback || ""),
    });

    if (payload.reviewRequest.route === "private") {
      const bootstrap = await db.getBootstrap(payload.reviewRequest.businessId);
      const owners = await db.listBusinessUsers(payload.reviewRequest.businessId);
      const customer = bootstrap.customers.find((entry) => entry.id === payload.reviewRequest.customerId) || null;
      const primaryOwner = owners[0] || null;

      await messenger.sendOwnerAlert({
        business: bootstrap.business,
        owner: primaryOwner,
        customer,
        reviewRequest: payload.reviewRequest,
        rating,
        feedback: String(feedback || ""),
      });
    }

    return res.status(201).json(payload);
  } catch (error) {
    if (error.message === "request_not_found") {
      return res.status(404).json({ error: "review request not found" });
    }
    if (error.message === "request_expired") {
      return res.status(410).json({ error: "This review link has expired" });
    }
    if (error.message === "request_revoked") {
      return res.status(410).json({ error: "This review link has been revoked" });
    }
    return res.status(500).json({ error: error.message || "Unable to save feedback" });
  }
});

app.get("/feedback", (_req, res) => {
  res.sendFile(path.join(rootDir, "feedback.html"));
});

app.get("/terms", (_req, res) => {
  res.sendFile(path.join(rootDir, "terms.html"));
});

app.get("/privacy", (_req, res) => {
  res.sendFile(path.join(rootDir, "privacy.html"));
});

app.get("/support", (_req, res) => {
  res.sendFile(path.join(rootDir, "support.html"));
});

app.use((_req, res) => {
  res.sendFile(path.join(rootDir, "index.html"));
});

app.listen(port, host, () => {
  console.log(`ReviewFlow MVP running on http://${host}:${port}`);
  console.log(`Database mode: ${db.mode}`);
  console.log(`Supabase configured: ${Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_ANON_KEY)}`);
});

async function requireAuth(req, res, next) {
  const accessToken = getAccessToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const ownerSession = await db.getOwnerSession(accessToken);
  if (!ownerSession) {
    return res.status(401).json({ error: "Authentication required" });
  }

  req.accessToken = accessToken;
  req.ownerSession = ownerSession;
  return next();
}

function getAccessToken(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) {
    return null;
  }
  return header.slice("Bearer ".length);
}

function normalizePublicHttpUrl(value) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

async function getOrCreateDemoAccount() {
  try {
    return await db.loginOwner({
      email: demoAccount.email,
      password: demoAccount.password,
    });
  } catch (error) {
    if (error.message !== "invalid_credentials") {
      throw error;
    }
  }

  try {
    return await db.registerOwner({
      businessName: demoAccount.businessName,
      niche: demoAccount.niche,
      googleReviewUrl: demoAccount.googleReviewUrl,
      fullName: demoAccount.fullName,
      email: demoAccount.email,
      password: demoAccount.password,
    });
  } catch (error) {
    if (error.message !== "user_exists") {
      throw error;
    }
  }

  return db.loginOwner({
    email: demoAccount.email,
    password: demoAccount.password,
  });
}

async function handleStripeWebhook(req, res) {
  let event;
  try {
    event = billing.constructWebhookEvent(req.body, req.headers["stripe-signature"]);
  } catch (error) {
    return res.status(400).send(`Webhook Error: ${error.message}`);
  }

  try {
    if (event.type === "checkout.session.completed") {
      await handleCheckoutSessionCompleted(event.data.object);
    }

    if (
      event.type === "customer.subscription.created" ||
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted"
    ) {
      await syncSubscription(event.data.object);
    }
  } catch (error) {
    return res.status(500).json({ error: error.message || "Webhook handling failed" });
  }

  return res.json({ received: true });
}

async function handleCheckoutSessionCompleted(session) {
  const metadata = session.metadata || {};
  const businessId = metadata.businessId || null;
  if (!businessId) {
    return;
  }

  const business = await db.getBusinessById(businessId);
  if (!business) {
    return;
  }

  const existingBilling = business.billing || {};
  const billingEmail = session.customer_details?.email || existingBilling.billingEmail || null;
  const subscriptionId = session.subscription || null;

  if (subscriptionId) {
    const subscription = await billing.retrieveSubscription(subscriptionId);
    await db.updateBusinessBilling(
      business.id,
      mapSubscriptionToBilling(subscription, {
        billingCustomerId: session.customer || existingBilling.billingCustomerId,
        billingEmail,
      })
    );
    return;
  }

  await db.updateBusinessBilling(business.id, {
    billingCustomerId: session.customer || existingBilling.billingCustomerId,
    billingSubscriptionId: existingBilling.billingSubscriptionId || null,
    billingEmail,
    subscriptionStatus: "paid",
    subscriptionPlan: metadata.planCode || existingBilling.subscriptionPlan || null,
    subscriptionCurrentPeriodEnd: existingBilling.subscriptionCurrentPeriodEnd || null,
  });
}

async function syncSubscription(subscription) {
  const billingCustomerId =
    (typeof subscription.customer === "object" ? subscription.customer.id : null) || subscription.customer || null;
  const business =
    (billingCustomerId ? await db.getBusinessByBillingCustomerId(billingCustomerId) : null) ||
    (subscription.id ? await db.getBusinessByBillingSubscriptionId(subscription.id) : null) ||
    (subscription.metadata?.businessId ? await db.getBusinessById(subscription.metadata.businessId) : null);

  if (!business) {
    return;
  }

  await db.updateBusinessBilling(
    business.id,
    mapSubscriptionToBilling(subscription, {
      billingCustomerId,
      billingEmail: business.billing?.billingEmail || null,
      subscriptionPlan: business.billing?.subscriptionPlan || null,
    })
  );
}
