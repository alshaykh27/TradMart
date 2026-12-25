import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureProductVariants } from "@/lib/safka/property";
import { parseProductVariants } from "@/lib/products/variants";

/**
 * GET /api/products/[id]/variants — customer-selectable Safka variants.
 *
 * Most products have no variants stored locally (older syncs), so the
 * authoritative list is fetched from Safka server-side and persisted.
 * Only id/label/stock/availability cross to the browser — no Safka key,
 * no cost, no commission.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const admin = createAdminClient();
  const { data: product } = await admin
    .from("products")
    .select("id, safka_product_id, variants, commission, stock, is_published")
    .eq("id", id)
    .eq("is_published", true)
    .maybeSingle();
  if (!product) {
    return NextResponse.json({ ok: false, variants: [] }, { status: 404 });
  }
  const ensured = await ensureProductVariants(product, async (productId, variants) => {
    await admin.from("products").update({ variants: variants as never }).eq("id", productId);
  });
  return NextResponse.json({
    ok: true,
    stock: product.stock,
    variants: parseProductVariants(ensured.variants),
  });
}
