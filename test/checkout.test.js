const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migration = fs.readFileSync(
  path.join(__dirname, '../supabase/migrations/20261207093000_add_application_payment_checkout.sql'),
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
