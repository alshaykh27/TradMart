-- Internal ad-source attribution per order (UTM params + fbclid from the
-- landing link, landing path, sanitised referrer). Nullable jsonb, no
-- backfill: existing orders simply have no recorded source. Written by the
-- order API only; never shown to customers.
alter table public.orders
  add column if not exists attribution jsonb;

comment on column public.orders.attribution is
  'Internal order source attribution: utm_source/medium/campaign/content/term, fbclid, landingPath, referrer (origin+path only).';
