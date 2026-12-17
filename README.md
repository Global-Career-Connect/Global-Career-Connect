# Global Career Connect

## Configure Supabase

Copy `.env.example` to `.env` and set:

```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-public-anon-key
PORT=3000
```

The URL and anon key are public client configuration. The server exposes only those two values at `/api/config`; access is controlled by Supabase Auth and the Row Level Security policies.
For static hosting, the browser falls back to the project's public Supabase URL and publishable key when the relative config endpoint is unavailable or does not return JSON. Local Express development continues to use `.env`. Add the active site's sign-up redirect URL to Supabase Auth's allowed redirect URLs.

`SUPABASE_SERVICE_ROLE_KEY` is optional and is not used by this application. If a future trusted server operation requires it, keep the value in `.env` or the hosting provider's secret manager. Never expose it in browser code, HTML, or the `/api/config` response. Applicant submissions, dashboard reads, private CV access, and admin updates currently use the signed-in user's session and Supabase RLS rather than a service-role client.

## Run locally

Requirements: Node.js 22 or newer.

```bash
npm install
cp .env.example .env
# Add your Supabase URL and anon key to .env
npm start
```

Open `http://localhost:3000`. Supabase Auth must allow the local application URL as a redirect/site URL. The HTML, scripts, and navigation use relative paths so the same frontend works under a GitHub Pages project subpath.
Authorized admins can open `http://localhost:3000/admin.html` directly or are redirected there after signing in. The Admin Workspace verifies the signed-in user against `public.user_roles`; use `/index.html?view=applicant` to stay on the applicant site when signed in as an admin.

## Standalone simulated M-Pesa screen

Open `/payment-demo.html` to try the standalone payment-screen simulation with a fake applicant. It makes no payment-provider or Supabase requests and does not change application records. Application submissions use the separate verification checkout below.

## Structured digital CVs

Apply the SQL migration in `supabase/migrations/20261207090000_add_application_cv_data.sql` to the Supabase database before accepting builder-based applications. It adds `applications.cv_data` and makes `cv_object_path` nullable; existing uploaded CV records and the admin download fallback remain supported. Applicants can build, preview, and print a CV, and authorized users can reopen the submitted CV snapshot from the applicant portal or admin workspace.

## M-Pesa verification checkout

Apply `supabase/migrations/20261207093000_add_application_payment_checkout.sql` and then `supabase/migrations/20261217151300_replace_simulated_checkout_with_daraja.sql`. The checkout starts a Safaricom Daraja Sandbox STK Push from the `mpesa-stk-push` Edge Function and receives asynchronous results at `mpesa-callback`. Sandbox payments are tests and do not move real money. Manual Till payments remain unavailable until verified instructions are configured.

Link the Supabase project, then configure the Daraja Sandbox credentials and a callback URL with a long random token. Use the same callback URL in the `DARAJA_CALLBACK_URL` secret and Safaricom's Daraja app configuration:

```sh
supabase secrets set \
  DARAJA_CONSUMER_KEY="YOUR_SANDBOX_CONSUMER_KEY" \
  DARAJA_CONSUMER_SECRET="YOUR_SANDBOX_CONSUMER_SECRET" \
  DARAJA_SHORTCODE="174379" \
  DARAJA_PASSKEY="YOUR_SANDBOX_PASSKEY" \
  DARAJA_CALLBACK_URL="https://YOUR_PROJECT_REF.supabase.co/functions/v1/mpesa-callback?token=YOUR_LONG_RANDOM_TOKEN"

supabase db push
supabase functions deploy mpesa-stk-push
supabase functions deploy mpesa-callback --no-verify-jwt
```

Replace the placeholders locally and keep the callback token private. The callback endpoint validates that token because Safaricom callbacks do not carry a Supabase user JWT.

## Database and Storage assumptions

The application expects these existing Supabase resources:

- `public.applicant_profiles`: `id` (Auth user UUID), `full_name`, `phone`, and `updated_at`.
- `public.applications`: `id`, `reference`, `applicant_id`, `applicant_name`, `applicant_email`, `applicant_phone`, `sector`, `role`, `country`, `experience_years`, `cv_object_path`, `cv_original_name`, `cv_data`, `payment_status`, `payment_amount`, `payment_phone`, `mpesa_receipt`, `paid_at`, `status`, `submitted_at`, and `updated_at`.
- `public.application_status_history`: `application_id`, `status`, `note`, `changed_at`, and `changed_by`.
- `public.user_roles`: `user_id` and `role`, including `admin`.
- Private Storage bucket `cvs`, with policies allowing the owner and authorized admins to upload/read objects under the user's UUID folder.

Sector values are `healthcare`, `security`, `domestic`, and `casual`. Roles offered by this UI are Nursing, Caregiving, Security Guard, House Help, and Casual Worker. Countries offered are Dubai, Qatar, USA, Canada, and United Kingdom. Application statuses are `submitted`, `under_review`, `documents_verified`, `interview_scheduled`, `shortlisted`, `rejected`, `visa_processing`, `approved`, and `withdrawn`.

The application status-history trigger should set `changed_by` to `auth.uid()` for authenticated updates. Admin status changes are made with the admin's user session so RLS and the trigger can validate and record the actor.

CV files are uploaded to the private `cvs` bucket at `<auth-user-uuid>/<random-uuid>.<extension>`. Dashboards request short-lived signed URLs only after their Supabase access checks. The browser never receives a service-role key.

## Test

```bash
npm test
```
