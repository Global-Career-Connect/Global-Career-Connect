const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migration = fs.readFileSync(
  path.join(__dirname, '../supabase/migrations/20261207093000_add_application_payment_checkout.sql'),
  'utf8'
);
const darajaMigration = fs.readFileSync(
  path.join(__dirname, '../supabase/migrations/20261217151300_replace_simulated_checkout_with_daraja.sql'),
  'utf8'
);
const stkFunction = fs.readFileSync(
  path.join(__dirname, '../supabase/functions/mpesa-stk-push/index.ts'),
  'utf8'
);
const callbackFunction = fs.readFileSync(
  path.join(__dirname, '../supabase/functions/mpesa-callback/index.ts'),
  'utf8'
);

test('payment migration adds constrained application payment fields', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid'/);
  assert.match(migration, /payment_status IN \('unpaid', 'pending', 'paid', 'failed'\)/);
  assert.match(migration, /payment_amount integer NOT NULL DEFAULT 500/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS payment_phone text/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS mpesa_receipt text/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS paid_at timestamptz/);
});

test('simulated payment confirmation is owner-scoped and blocks direct applicant edits', () => {
  assert.match(migration, /guard_applicant_application_inserts/);
  assert.match(migration, /NEW\.payment_status <> 'unpaid'/);
  assert.match(migration, /NEW\.payment_amount <> 500/);
  assert.match(migration, /applicant_id = auth\.uid\(\)[\s\S]*FOR UPDATE/);
  assert.match(migration, /application_row\.payment_status NOT IN \('unpaid', 'failed'\)/);
  assert.match(migration, /set_config\('gcc\.simulated_payment_confirmation', 'on', true\)/);
  assert.match(migration, /Applicants cannot change application or verification fields/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.confirm_simulated_application_payment/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.confirm_simulated_application_payment[\s\S]*TO authenticated/);
  assert.match(migration, /SIM-' \|\|/);
});

test('Daraja migration removes the simulated payment path and stores request identifiers', () => {
  assert.match(darajaMigration, /ADD COLUMN IF NOT EXISTS checkout_request_id text/);
  assert.match(darajaMigration, /ADD COLUMN IF NOT EXISTS merchant_request_id text/);
  assert.match(darajaMigration, /DROP POLICY IF EXISTS applications_applicant_simulated_payment_update/);
  assert.match(darajaMigration, /DROP FUNCTION IF EXISTS public\.confirm_simulated_application_payment/);
});

test('STK Push verifies ownership, prevents duplicate pending requests, and uses Daraja sandbox', () => {
  assert.match(stkFunction, /auth\.getUser\(accessToken\)/);
  assert.match(stkFunction, /\.eq\("applicant_id", authData\.user\.id\)/);
  assert.match(stkFunction, /application\.payment_status === "paid"/);
  assert.match(stkFunction, /shortcode !== "174379"/);
  assert.match(stkFunction, /CustomerPayBillOnline/);
  assert.match(stkFunction, /254\[71\]\\d\{8\}/);
  assert.match(stkFunction, /oauth\/v1\/generate\?grant_type=client_credentials/);
  assert.match(stkFunction, /mpesa\/stkpush\/v1\/processrequest/);
  assert.match(stkFunction, /checkout_request_id: darajaResult\.CheckoutRequestID/);
  assert.match(stkFunction, /DARAJA_CALLBACK_URL/);
});

test('Daraja callback authenticates its URL token and stores paid receipt or failed status', () => {
  assert.match(callbackFunction, /isAuthorizedCallback/);
  assert.match(callbackFunction, /CheckoutRequestID/);
  assert.match(callbackFunction, /ResultCode === 0/);
  assert.match(callbackFunction, /MpesaReceiptNumber/);
  assert.match(callbackFunction, /payment_status: paid \? "paid" : "failed"/);
  assert.match(callbackFunction, /paid_at: paid \? new Date\(\)\.toISOString\(\) : null/);
});
