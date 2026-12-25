-- Prayer chair price update approved by Mohamed on 2026-12-25.
-- Catalog/cart surface: base price = cost 225 + commission 239 = 464,
-- plus the existing 85 EGP folded shipping = 549 EGP displayed/charged.
-- The /lp/chair bundle totals (1 = 549, 2 = 999, 3 = 1,299 unchanged)
-- are priced server-side in lib/orders/chair-offer.ts.
-- Apply together with merging/deploying the matching code change so the
-- catalog and landing page never show different chair prices.
update public.products
set
  commission = 239,
  price = 464,
  shipping_included = true,
  shipping_fold = 85
where id = '1789060a-89e4-4d87-8c89-32ba0412579a'
  and cost_price = 225;
