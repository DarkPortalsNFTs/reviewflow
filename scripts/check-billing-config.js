require("dotenv").config();

const required = [
  "APP_BASE_URL",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_PRICE_STARTER_MONTHLY",
  "STRIPE_PRICE_GROWTH_MONTHLY",
  "STRIPE_PRICE_ONBOARDING",
];

const missing = required.filter((key) => !process.env[key]);
const appBaseUrl = process.env.APP_BASE_URL || "";
const warnings = [];
const errors = [];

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

if (appBaseUrl && !/^https:\/\//.test(appBaseUrl) && !appBaseUrl.startsWith("http://localhost")) {
  warnings.push("APP_BASE_URL should use https for any non-local billing environment");
}

if (
  process.env.STRIPE_SECRET_KEY &&
  !looksLikePlaceholder(process.env.STRIPE_SECRET_KEY) &&
  !/^sk_/.test(process.env.STRIPE_SECRET_KEY)
) {
  errors.push("STRIPE_SECRET_KEY does not look like a Stripe secret key");
}

if (
  process.env.STRIPE_WEBHOOK_SECRET &&
  !looksLikePlaceholder(process.env.STRIPE_WEBHOOK_SECRET) &&
  !/^whsec_/.test(process.env.STRIPE_WEBHOOK_SECRET)
) {
  errors.push("STRIPE_WEBHOOK_SECRET does not look like a Stripe webhook secret");
}

const priceVars = [
  "STRIPE_PRICE_STARTER_MONTHLY",
  "STRIPE_PRICE_GROWTH_MONTHLY",
  "STRIPE_PRICE_ONBOARDING",
];

priceVars.forEach((key) => {
  const value = process.env[key];
  if (value && !looksLikePlaceholder(value) && !/^price_/.test(value)) {
    errors.push(`${key} does not look like a Stripe price ID`);
  }
});

required.forEach((key) => {
  if (looksLikePlaceholder(process.env[key])) {
    errors.push(`${key} still looks like a placeholder value`);
  }
});

if (appBaseUrl && !appBaseUrl.startsWith("http://localhost") && looksLikePlaceholder(appBaseUrl)) {
  errors.push("APP_BASE_URL still looks like a placeholder value");
}

console.log("ReviewFlow billing readiness");
console.log(`Required present: ${required.length - missing.length}/${required.length}`);

if (missing.length) {
  console.log(`Missing billing vars: ${missing.join(", ")}`);
} else {
  console.log("Billing vars: complete");
}

if (errors.length) {
  errors.forEach((error) => console.log(`Error: ${error}`));
}

if (warnings.length) {
  warnings.forEach((warning) => console.log(`Warning: ${warning}`));
}

process.exit(missing.length || errors.length ? 1 : 0);
