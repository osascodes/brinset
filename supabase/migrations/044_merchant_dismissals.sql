-- Persist merchant welcome and getting-started dismissal per business.
-- Does not change existing business records or storefront content.

alter table public.businesses
  add column if not exists guide_dismissed_at timestamptz,
  add column if not exists welcome_seen_at timestamptz;
