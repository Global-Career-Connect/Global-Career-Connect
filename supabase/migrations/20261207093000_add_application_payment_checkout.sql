ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS payment_amount integer NOT NULL DEFAULT 500,
  ADD COLUMN IF NOT EXISTS payment_phone text,
  ADD COLUMN IF NOT EXISTS mpesa_receipt text,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.applications'::regclass
      AND conname = 'applications_payment_status_check'
  ) THEN
    ALTER TABLE public.applications
      ADD CONSTRAINT applications_payment_status_check
      CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed'));
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_applicant_application_inserts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  is_admin boolean;
BEGIN
  IF auth.role() IS NULL OR auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to create applications.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role = 'admin'
  ) INTO is_admin;

  IF is_admin THEN
    RETURN NEW;
  END IF;

  IF NEW.applicant_id IS DISTINCT FROM auth.uid()
    OR NEW.payment_status <> 'unpaid'
    OR NEW.payment_amount <> 500
    OR NEW.payment_phone IS NOT NULL
    OR NEW.mpesa_receipt IS NOT NULL
    OR NEW.paid_at IS NOT NULL THEN
    RAISE EXCEPTION 'New applicant applications must start unpaid at the configured fee.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_applicant_application_inserts ON public.applications;
CREATE TRIGGER guard_applicant_application_inserts
  BEFORE INSERT ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_applicant_application_inserts();

CREATE OR REPLACE FUNCTION public.guard_applicant_application_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  is_admin boolean;
BEGIN
  IF auth.role() IS NULL OR auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to update applications.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role = 'admin'
  ) INTO is_admin;

  IF is_admin THEN
    RETURN NEW;
  END IF;

  IF OLD.applicant_id IS DISTINCT FROM auth.uid()
    OR NEW.applicant_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Applicants may only update their own application payment.';
  END IF;

  IF (to_jsonb(NEW) - ARRAY['payment_status', 'payment_phone', 'mpesa_receipt', 'paid_at'])
    IS DISTINCT FROM
    (to_jsonb(OLD) - ARRAY['payment_status', 'payment_phone', 'mpesa_receipt', 'paid_at']) THEN
    RAISE EXCEPTION 'Applicants cannot change application or verification fields.';
  END IF;

  IF current_setting('gcc.simulated_payment_confirmation', true) IS DISTINCT FROM 'on'
    OR OLD.payment_status NOT IN ('unpaid', 'failed')
    OR NEW.payment_status <> 'paid'
    OR NEW.payment_amount <> OLD.payment_amount
    OR NEW.payment_phone IS NULL
    OR NEW.payment_phone !~ '^\+254[71][0-9]{8}$'
    OR NEW.mpesa_receipt IS NULL
    OR NEW.mpesa_receipt !~ '^SIM-[A-F0-9]{12}$'
    OR NEW.paid_at IS NULL THEN
    RAISE EXCEPTION 'Payment updates must come from the simulated checkout confirmation.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_applicant_application_updates ON public.applications;
CREATE TRIGGER guard_applicant_application_updates
  BEFORE UPDATE ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_applicant_application_updates();

CREATE OR REPLACE FUNCTION public.confirm_simulated_application_payment(
  p_application_id uuid,
  p_phone text
)
RETURNS TABLE(payment_status text, mpesa_receipt text, paid_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  application_row public.applications%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in before confirming a simulated payment.';
  END IF;

  IF p_phone IS NULL OR p_phone !~ '^\+254[71][0-9]{8}$' THEN
    RAISE EXCEPTION 'Enter a valid Kenyan M-Pesa phone number.';
  END IF;

  SELECT *
  INTO application_row
  FROM public.applications
  WHERE id = p_application_id
    AND applicant_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application was not found for this account.';
  END IF;

  IF application_row.payment_status = 'paid' THEN
    RETURN QUERY SELECT application_row.payment_status, application_row.mpesa_receipt, application_row.paid_at;
    RETURN;
  END IF;

  IF application_row.payment_status NOT IN ('unpaid', 'failed') THEN
    RAISE EXCEPTION 'This application payment cannot be confirmed from its current state.';
  END IF;

  PERFORM pg_catalog.set_config('gcc.simulated_payment_confirmation', 'on', true);

  UPDATE public.applications AS application
  SET payment_status = 'paid',
      payment_phone = p_phone,
      mpesa_receipt = 'SIM-' || pg_catalog.upper(
        pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12)
      ),
      paid_at = pg_catalog.now()
  WHERE application.id = p_application_id
  RETURNING application.* INTO application_row;

  RETURN QUERY SELECT application_row.payment_status, application_row.mpesa_receipt, application_row.paid_at;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_simulated_application_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_simulated_application_payment(uuid, text) TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'applications'
      AND policyname = 'applications_applicant_simulated_payment_update'
  ) THEN
    CREATE POLICY applications_applicant_simulated_payment_update
      ON public.applications
      FOR UPDATE
      TO authenticated
      USING (applicant_id = auth.uid() AND payment_status IN ('unpaid', 'failed'))
      WITH CHECK (applicant_id = auth.uid() AND payment_status = 'paid');
  END IF;
END;
$$;
