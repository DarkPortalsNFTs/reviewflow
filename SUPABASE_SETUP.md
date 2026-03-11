# ReviewFlow Supabase Setup

1. Create a Supabase project.
2. Open the SQL editor and run `supabase/schema.sql`.
3. In Authentication, enable Email auth.
4. For local testing, disable email confirmation or be prepared for sign-up sessions to be delayed until confirmation.
5. Copy these values into `.env`:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SUPABASE_ANON_KEY`
   - `APP_BASE_URL`
   - optional: `OWNER_ALERT_SMS_TO`
6. Restart the app with `npm start`.
7. Open `/` and confirm the runtime label shows `DB: supabase` and `Supabase: ready`.
8. Run `npm run check:supabase` to verify required env vars are present before deploying.
9. Use the dashboard `Test delivery` panel to validate branded outbound messages after adding provider keys.
10. If billing is enabled, also complete `STRIPE_SETUP.md` so paid plan checkout can go live.

Notes:
- The app automatically uses local JSON fallback when any required Supabase env var is missing.
- Public feedback links expire after `PUBLIC_REVIEW_TOKEN_HOURS` and can be revoked or refreshed from the owner dashboard.
- Twilio and Resend are optional. Without them, the app records mock delivery.
- Low-rated feedback notifications go to the first business owner email on record and optionally to `OWNER_ALERT_SMS_TO`.
