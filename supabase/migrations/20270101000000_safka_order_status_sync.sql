-- Safka orderHook status sync: exact Safka status, when Safka last
-- changed it (stale/duplicate guard), and commission if Safka sends it.
alter table public.orders
  add column if not exists safka_status text,
  add column if not exists safka_status_updated_at timestamptz,
  add column if not exists safka_commission numeric;
