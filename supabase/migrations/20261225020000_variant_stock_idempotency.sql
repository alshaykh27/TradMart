-- Variant choice + checkout idempotency.
-- orders.idempotency_key: one key per checkout attempt; the unique index is
-- the hard guarantee that a double tap / retry cannot create two orders.
-- orders.purchase_event_id: stable Meta/TikTok dedup id for the order, so an
-- idempotent replay returns the same event id instead of minting a new one.
-- order_items.safka_property_id / variant_label: the variant the customer
-- actually chose, so manual Safka forwarding sends the same property.
alter table public.orders add column if not exists idempotency_key uuid;
alter table public.orders add column if not exists purchase_event_id uuid;
create unique index if not exists orders_idempotency_key_unique
  on public.orders (idempotency_key)
  where idempotency_key is not null;
alter table public.order_items add column if not exists safka_property_id text;
alter table public.order_items add column if not exists variant_label text;
