require('dotenv').config();

const required = [
  'APP_BASE_URL',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ANON_KEY',
];

const recommended = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_PRICE_STARTER_MONTHLY',
  'STRIPE_PRICE_GROWTH_MONTHLY',
  'STRIPE_PRICE_ONBOARDING',
  'RESEND_API_KEY',
  'RESEND_FROM_EMAIL',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_FROM_NUMBER',
  'OWNER_ALERT_SMS_TO',
];

const missingRequired = required.filter((key) => !process.env[key]);
const missingRecommended = recommended.filter((key) => !process.env[key]);
const appBaseUrl = process.env.APP_BASE_URL || '';
const warnings = [];
const errors = [];

function looksLikePlaceholder(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  return (
    /^<[^>]+>$/.test(normalized) ||
    normalized.includes('your-') ||
    normalized.includes('example') ||
    normalized.includes('placeholder') ||
    normalized.includes('replace-me') ||
    normalized.includes('redacted') ||
    normalized.includes('secret') ||
    normalized === 'test' ||
    normalized === 'changeme'
  );
}

if (appBaseUrl && !/^https:\/\//.test(appBaseUrl)) {
  errors.push('APP_BASE_URL should use https in production');
}

if (appBaseUrl.includes('localhost')) {
  errors.push('APP_BASE_URL should not point to localhost in production');
}

required.forEach((key) => {
  if (looksLikePlaceholder(process.env[key])) {
    errors.push(`${key} still looks like a placeholder value`);
  }
});

const configuredBillingVars = recommended
  .filter((key) => key.startsWith('STRIPE_'))
  .filter((key) => process.env[key]);

configuredBillingVars.forEach((key) => {
  const value = process.env[key];
  if (looksLikePlaceholder(value)) {
    errors.push(`${key} still looks like a placeholder value`);
  }
});

if (
  process.env.STRIPE_SECRET_KEY &&
  !looksLikePlaceholder(process.env.STRIPE_SECRET_KEY) &&
  !/^sk_/.test(process.env.STRIPE_SECRET_KEY)
) {
  errors.push('STRIPE_SECRET_KEY does not look like a Stripe secret key');
}

['STRIPE_PRICE_STARTER_MONTHLY', 'STRIPE_PRICE_GROWTH_MONTHLY', 'STRIPE_PRICE_ONBOARDING'].forEach((key) => {
  const value = process.env[key];
  if (value && !looksLikePlaceholder(value) && !/^price_/.test(value)) {
    errors.push(`${key} does not look like a Stripe price ID`);
  }
});

if (
  process.env.STRIPE_WEBHOOK_SECRET &&
  !looksLikePlaceholder(process.env.STRIPE_WEBHOOK_SECRET) &&
  !/^whsec_/.test(process.env.STRIPE_WEBHOOK_SECRET)
) {
  errors.push('STRIPE_WEBHOOK_SECRET does not look like a Stripe webhook secret');
}

console.log('ReviewFlow production readiness');
console.log(`Required present: ${required.length - missingRequired.length}/${required.length}`);
console.log(`Recommended present: ${recommended.length - missingRecommended.length}/${recommended.length}`);

if (missingRequired.length) {
  console.log(`Missing required vars: ${missingRequired.join(', ')}`);
} else {
  console.log('Required vars: complete');
}

if (missingRecommended.length) {
  console.log(`Missing recommended vars: ${missingRecommended.join(', ')}`);
} else {
  console.log('Recommended vars: complete');
}

if (errors.length) {
  errors.forEach((error) => console.log(`Error: ${error}`));
}

if (warnings.length) {
  warnings.forEach((warning) => console.log(`Warning: ${warning}`));
}

process.exit(missingRequired.length || errors.length ? 1 : 0);
