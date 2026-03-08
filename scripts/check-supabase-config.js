require("dotenv").config();

const required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY", "APP_BASE_URL"];
const optional = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER", "RESEND_API_KEY", "RESEND_FROM_EMAIL", "OWNER_ALERT_SMS_TO"];

const missing = required.filter((key) => !process.env[key]);
const presentOptional = optional.filter((key) => process.env[key]);

console.log("ReviewFlow Supabase readiness");
console.log(`Required present: ${required.length - missing.length}/${required.length}`);

if (missing.length) {
  console.log(`Missing required vars: ${missing.join(", ")}`);
  process.exitCode = 1;
} else {
  console.log("Supabase configuration looks complete.");
}

console.log(`Optional integrations configured: ${presentOptional.length ? presentOptional.join(", ") : "none"}`);
