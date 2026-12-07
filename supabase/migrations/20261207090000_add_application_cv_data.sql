ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS cv_data jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.applications
  ALTER COLUMN cv_object_path DROP NOT NULL;
