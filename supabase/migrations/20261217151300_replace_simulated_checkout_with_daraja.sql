ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS checkout_request_id text,
  ADD COLUMN IF NOT EXISTS merchant_request_id text;

CREATE UNIQUE INDEX IF NOT EXISTS applications_checkout_request_id_key
  ON public.applications (checkout_request_id)
  WHERE checkout_request_id IS NOT NULL;

DROP POLICY IF EXISTS applications_applicant_simulated_payment_update
  ON public.applications;

DROP FUNCTION IF EXISTS public.confirm_simulated_application_payment(uuid, text);
