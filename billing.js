const crypto = require("crypto");

const STRIPE_API_BASE_URL = "https://api.stripe.com/v1";

function createBilling() {
  const secretKey = normalizeConfiguredValue(process.env.STRIPE_SECRET_KEY);
  const webhookSecret = normalizeConfiguredValue(process.env.STRIPE_WEBHOOK_SECRET);

  const plans = {
    starter: {
      code: "starter",
      label: "Starter",
      mode: "subscription",
      priceId: normalizeConfiguredValue(process.env.STRIPE_PRICE_STARTER_MONTHLY) || "",
    },
    growth: {
      code: "growth",
      label: "Growth",
      mode: "subscription",
      priceId: normalizeConfiguredValue(process.env.STRIPE_PRICE_GROWTH_MONTHLY) || "",
    },
    onboarding: {
      code: "onboarding",
      label: "Onboarding",
      mode: "payment",
      priceId: normalizeConfiguredValue(process.env.STRIPE_PRICE_ONBOARDING) || "",
    },
  };

  return {
    isConfigured() {
      return Boolean(secretKey);
    },

    isWebhookConfigured() {
      return Boolean(secretKey && webhookSecret);
    },

    getPublicConfig() {
      return {
        enabled: Boolean(secretKey),
        provider: secretKey ? "stripe" : null,
        webhookConfigured: Boolean(secretKey && webhookSecret),
        plans: Object.values(plans).map((plan) => ({
          code: plan.code,
          label: plan.label,
          mode: plan.mode,
          configured: Boolean(plan.priceId),
        })),
      };
    },

    getPlan(planCode) {
      return plans[planCode] || null;
    },

    async createCheckoutSession({ planCode, business, owner }) {
      if (!secretKey) {
        throw new Error("billing_not_configured");
      }

      const plan = this.getPlan(planCode);
      if (!plan || !plan.priceId) {
        throw new Error("plan_not_configured");
      }

      const customer = await ensureCustomer({
        secretKey,
        business,
        owner,
      });
      const baseUrl = process.env.APP_BASE_URL || "http://localhost:3000";

      const session = await stripeRequest("/checkout/sessions", {
        secretKey,
        method: "POST",
        body: {
          mode: plan.mode,
          success_url: `${baseUrl}/?checkout=success`,
          cancel_url: `${baseUrl}/?checkout=cancelled`,
          customer: customer.id,
          "line_items[0][price]": plan.priceId,
          "line_items[0][quantity]": "1",
          "metadata[businessId]": business.id,
          "metadata[planCode]": plan.code,
          "metadata[businessName]": business.name,
          "metadata[ownerEmail]": owner.email,
          ...(plan.mode === "subscription"
            ? {
                "subscription_data[metadata][businessId]": business.id,
                "subscription_data[metadata][planCode]": plan.code,
                "subscription_data[metadata][businessName]": business.name,
                "subscription_data[metadata][ownerEmail]": owner.email,
              }
            : {}),
        },
      });

      if (!session.url) {
        throw new Error("checkout_url_missing");
      }

      return {
        id: session.id,
        url: session.url,
      };
    },

    async createPortalSession({ customerId }) {
      if (!secretKey) {
        throw new Error("billing_not_configured");
      }
      if (!customerId) {
        throw new Error("customer_not_found");
      }

      const baseUrl = process.env.APP_BASE_URL || "http://localhost:3000";
      const session = await stripeRequest("/billing_portal/sessions", {
        secretKey,
        method: "POST",
        body: {
          customer: customerId,
          return_url: `${baseUrl}/#auth`,
        },
      });

      if (!session.url) {
        throw new Error("portal_url_missing");
      }

      return {
        id: session.id,
        url: session.url,
      };
    },

    constructWebhookEvent(rawBody, signatureHeader) {
      if (!secretKey || !webhookSecret) {
        throw new Error("billing_not_configured");
      }
      if (!Buffer.isBuffer(rawBody)) {
        throw new Error("Webhook body must be raw bytes");
      }
      if (!signatureHeader) {
        throw new Error("Missing Stripe-Signature header");
      }

      const { timestamp, signatures } = parseStripeSignature(signatureHeader);
      if (!timestamp || !signatures.length) {
        throw new Error("Malformed Stripe-Signature header");
      }

      const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
      if (!Number.isFinite(ageSeconds) || ageSeconds > 300) {
        throw new Error("Webhook timestamp is outside the allowed tolerance");
      }

      const payload = `${timestamp}.${rawBody.toString("utf8")}`;
      const expected = crypto.createHmac("sha256", webhookSecret).update(payload).digest("hex");
      const expectedBuffer = Buffer.from(expected, "utf8");
      const matched = signatures.some((signature) => {
        const actualBuffer = Buffer.from(signature, "utf8");
        if (actualBuffer.length !== expectedBuffer.length) {
          return false;
        }
        return crypto.timingSafeEqual(actualBuffer, expectedBuffer);
      });

      if (!matched) {
        throw new Error("Invalid webhook signature");
      }

      return JSON.parse(rawBody.toString("utf8"));
    },

    async retrieveSubscription(subscriptionId) {
      if (!secretKey) {
        throw new Error("billing_not_configured");
      }

      return stripeRequest(`/subscriptions/${encodeURIComponent(subscriptionId)}`, {
        secretKey,
        method: "GET",
        query: {
          "expand[]": ["customer", "items.data.price"],
        },
      });
    },
  };
}

function normalizeConfiguredValue(value) {
  const normalized = String(value || "").trim();
  if (!normalized || looksLikePlaceholder(normalized)) {
    return "";
  }
  return normalized;
}

function looksLikePlaceholder(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  return (
    /^<[^>]+>$/.test(normalized) ||
    normalized.includes("your-") ||
    normalized.includes("example") ||
    normalized.includes("placeholder") ||
    normalized.includes("replace-me") ||
    normalized.includes("redacted") ||
    normalized.includes("secret") ||
    normalized === "test" ||
    normalized === "changeme"
  );
}

function mapSubscriptionToBilling(subscription, fallback = {}) {
  if (!subscription) {
    return {
      billingCustomerId: fallback.billingCustomerId || null,
      billingSubscriptionId: null,
      billingEmail: fallback.billingEmail || null,
      subscriptionStatus: "inactive",
      subscriptionPlan: null,
      subscriptionCurrentPeriodEnd: null,
    };
  }

  const firstItem = subscription.items?.data?.[0] || null;
  const priceId = firstItem?.price?.id || null;
  const customer = subscription.customer || null;

  return {
    billingCustomerId:
      (typeof customer === "object" ? customer.id : null) || subscription.customer || fallback.billingCustomerId || null,
    billingSubscriptionId: subscription.id,
    billingEmail:
      (typeof customer === "object" ? customer.email : null) || fallback.billingEmail || null,
    subscriptionStatus: mapStripeSubscriptionStatus(subscription.status),
    subscriptionPlan: subscription.metadata?.planCode || priceId || fallback.subscriptionPlan || null,
    subscriptionCurrentPeriodEnd: subscription.current_period_end
      ? new Date(Number(subscription.current_period_end) * 1000).toISOString()
      : fallback.subscriptionCurrentPeriodEnd || null,
  };
}

async function ensureCustomer({ secretKey, business, owner }) {
  const existingId = business.billing?.billingCustomerId || null;
  if (existingId) {
    return { id: existingId };
  }

  return stripeRequest("/customers", {
    secretKey,
    method: "POST",
    body: {
      email: business.billing?.billingEmail || owner.email,
      name: owner.fullName || business.name,
      "metadata[businessId]": business.id,
      "metadata[businessName]": business.name,
      "metadata[ownerEmail]": owner.email,
    },
  });
}

async function stripeRequest(path, { secretKey, method, body, query }) {
  const url = new URL(`${STRIPE_API_BASE_URL}${path}`);
  appendQuery(url.searchParams, query);

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body ? new URLSearchParams(body).toString() : undefined,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload.error?.message || response.statusText;
    throw new Error(detail || "Stripe API request failed");
  }

  return payload;
}

function appendQuery(searchParams, query) {
  if (!query) {
    return;
  }

  Object.entries(query).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      value.forEach((item) => searchParams.append(key, item));
      return;
    }
    if (value !== undefined && value !== null) {
      searchParams.append(key, value);
    }
  });
}

function parseStripeSignature(header) {
  const values = String(header)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [key, value] = part.split("=");
      return [key, value];
    });

  return {
    timestamp: values.find(([key]) => key === "t")?.[1] || null,
    signatures: values.filter(([key]) => key === "v1").map(([, value]) => value).filter(Boolean),
  };
}

function mapStripeSubscriptionStatus(status) {
  if (!status) {
    return "inactive";
  }

  if (
    status === "active" ||
    status === "trialing" ||
    status === "past_due" ||
    status === "canceled" ||
    status === "unpaid" ||
    status === "incomplete"
  ) {
    return status;
  }

  return "inactive";
}

module.exports = {
  createBilling,
  mapSubscriptionToBilling,
};
