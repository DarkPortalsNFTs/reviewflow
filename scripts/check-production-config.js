require('dotenv').config();

const required = [
  'APP_BASE_URL',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ANON_KEY',
];

const recommended = [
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

if (appBaseUrl && !/^https:\/\//.test(appBaseUrl)) {
  warnings.push('APP_BASE_URL should use https in production');
}

if (appBaseUrl.includes('localhost')) {
  warnings.push('APP_BASE_URL should not point to localhost in production');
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

if (warnings.length) {
  warnings.forEach((warning) => console.log(`Warning: ${warning}`));
}

process.exit(missingRequired.length ? 1 : 0);
