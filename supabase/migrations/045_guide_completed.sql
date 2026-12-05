-- Separate completion acknowledgement from early checklist dismissal.
-- Existing guide_dismissed_at values are left unchanged.

alter table public.businesses
  add column if not exists guide_completed_at timestamptz;
