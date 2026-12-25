alter table public.orders
  add column if not exists safka_send_status text,
  add column if not exists safka_send_error text,
  add column if not exists safka_send_attempted_at timestamptz;

alter table public.settings
  add column if not exists meta_test_event_code text;
