export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      products: {
        // safka_product_id is nullable: manually-added products (source =
        // 'manual') are created by hand in the admin panel and have no Safka
        // counterpart. Rows written by Safka always carry an id — the webhook
        // normalizer returns null for a payload with neither _id nor barcode.
        Row: {
          id: string;
          safka_product_id: string | null;
          barcode: string | null;
          name: string;
          description: string | null;
          price: number;
          image_url: string | null;
          images: Json | null;
          variants: Json | null;
          media_url: string | null;
          stock: number;
          status: string;
          is_published: boolean;
          cost_price: number | null;
          commission: number | null;
          // Safka's suggested selling price, parsed from the product note by the
          // sync (there is no structured API field for it). NULL when the note
          // is absent, malformed, or describes two quantity tiers — the admin
          // "use suggested commission" button is not rendered in that case.
          safka_suggested_price: number | null;
          // safka_suggested_price - cost_price, so applying it lands exactly on
          // the suggested price. Derived rather than read from the note, whose
          // own commission figure goes stale when sale_price changes.
          safka_suggested_commission: number | null;
          // 'safka' = mirrored from the Safka API/webhook; 'manual' = created
          // by hand. Safka writers must filter on source <> 'manual'.
          source: "safka" | "manual";
          // Storefront section. NULL = not categorised yet. Safka sends no
          // category, so this is always assigned by hand in the admin panel —
          // for synced AND manual products. Safka writers must never include it
          // in their update payloads or a sync would wipe the assignment.
          category_id: string | null;
          // "Free shipping" fold: when true the storefront shows price =
          // products.price + shipping_fold and the cart shows 0 shipping while
          // every line is folded. Display-only — orders, the Safka payload and
          // margin math keep using `price` and the real governorate fee.
          shipping_included: boolean;
          // The merchant's flat EGP assumption folded into the displayed price,
          // seeded from shipping_fold_default (85 = Cairo's fee). Null when not
          // included. NOT the per-governorate fee — a single display constant.
          shipping_fold: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          safka_product_id?: string | null;
          barcode?: string | null;
          name?: string;
          description?: string | null;
          price?: number;
          image_url?: string | null;
          images?: Json | null;
          variants?: Json | null;
          media_url?: string | null;
          stock?: number;
          status?: string;
          is_published?: boolean;
          cost_price?: number | null;
          commission?: number | null;
          safka_suggested_price?: number | null;
          safka_suggested_commission?: number | null;
          source?: "safka" | "manual";
          category_id?: string | null;
          shipping_included?: boolean;
          shipping_fold?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          safka_product_id?: string | null;
          barcode?: string | null;
          name?: string;
          description?: string | null;
          price?: number;
          image_url?: string | null;
          images?: Json | null;
          variants?: Json | null;
          media_url?: string | null;
          stock?: number;
          status?: string;
          is_published?: boolean;
          cost_price?: number | null;
          commission?: number | null;
          safka_suggested_price?: number | null;
          safka_suggested_commission?: number | null;
          source?: "safka" | "manual";
          category_id?: string | null;
          shipping_included?: boolean;
          shipping_fold?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      categories: {
        Row: {
          id: string;
          name_ar: string;
          slug: string;
          icon: string | null;
          display_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name_ar: string;
          slug: string;
          icon?: string | null;
          display_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name_ar?: string;
          slug?: string;
          icon?: string | null;
          display_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      governorate_pricing: {
        Row: {
          governorate_id: string;
          name_ar: string;
          name_en: string;
          safka_shipping_fee: number;
          updated_at: string;
        };
        Insert: {
          governorate_id: string;
          name_ar: string;
          name_en?: string;
          safka_shipping_fee: number;
          updated_at?: string;
        };
        Update: {
          governorate_id?: string;
          name_ar?: string;
          name_en?: string;
          safka_shipping_fee?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      safka_cities: {
        Row: {
          city_id: string;
          governorate_id: string;
          name_ar: string;
          name_en: string;
          updated_at: string;
        };
        Insert: {
          city_id: string;
          governorate_id: string;
          name_ar: string;
          name_en?: string;
          updated_at?: string;
        };
        Update: {
          city_id?: string;
          governorate_id?: string;
          name_ar?: string;
          name_en?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          safka_order_id: string | null;
          safka_send_status: string | null;
          safka_send_error: string | null;
          safka_send_attempted_at: string | null;
          safka_status: string | null;
          safka_status_updated_at: string | null;
          safka_commission: number | null;
          customer_name: string;
          phone: string;
          country: string;
          city: string;
          city_id: string | null;
          governorate: string | null;
          shipping_governorate: string | null;
          address: string;
          subtotal: number;
          shipping_fee: number;
          total: number;
          status: string;
          created_at: string;
          updated_at: string;
          attribution: Json | null;
          idempotency_key: string | null;
          purchase_event_id: string | null;
        };
        Insert: {
          id?: string;
          safka_order_id?: string | null;
          safka_send_status?: string | null;
          safka_send_error?: string | null;
          safka_send_attempted_at?: string | null;
          safka_status?: string | null;
          safka_status_updated_at?: string | null;
          safka_commission?: number | null;
          customer_name: string;
          phone: string;
          country: string;
          city: string;
          city_id?: string | null;
          governorate?: string | null;
          shipping_governorate?: string | null;
          address: string;
          subtotal?: number;
          shipping_fee?: number;
          total?: number;
          status?: string;
          created_at?: string;
          updated_at?: string;
          attribution?: Json | null;
          idempotency_key?: string | null;
          purchase_event_id?: string | null;
        };
        Update: {
          id?: string;
          safka_order_id?: string | null;
          safka_send_status?: string | null;
          safka_send_error?: string | null;
          safka_send_attempted_at?: string | null;
          safka_status?: string | null;
          safka_status_updated_at?: string | null;
          safka_commission?: number | null;
          customer_name?: string;
          phone?: string;
          country?: string;
          city?: string;
          city_id?: string | null;
          governorate?: string | null;
          shipping_governorate?: string | null;
          address?: string;
          subtotal?: number;
          shipping_fee?: number;
          total?: number;
          status?: string;
          created_at?: string;
          updated_at?: string;
          attribution?: Json | null;
          idempotency_key?: string | null;
          purchase_event_id?: string | null;
        };
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          order_id: string;
          product_id: string | null;
          quantity: number;
          price: number;
          safka_property_id: string | null;
          variant_label: string | null;
        };
        Insert: {
          id?: string;
          order_id: string;
          product_id?: string | null;
          quantity: number;
          price: number;
          safka_property_id?: string | null;
          variant_label?: string | null;
        };
        Update: {
          id?: string;
          order_id?: string;
          product_id?: string | null;
          quantity?: number;
          price?: number;
          safka_property_id?: string | null;
          variant_label?: string | null;
        };
        Relationships: [];
      };
      settings: {
        Row: {
          id: string;
          store_name: string;
          shipping_markup: number;
          /** Flat EGP fold prefilled when a product is marked "free shipping". */
          shipping_fold_default: number;
          /** Public. Renamed from facebook_pixel_id in Phase 8. */
          meta_pixel_id: string | null;
          /** Server-only. Never leaves the server. */
          meta_capi_token: string | null;
          /** Server-only Meta Test Events code; null in normal operation. */
          meta_test_event_code: string | null;
          /** Public. */
          tiktok_pixel_id: string | null;
          /** Server-only. Never leaves the server. */
          tiktok_api_token: string | null;
          /** Public. Facebook page link rendered in the footer (Phase 13). */
          facebook_url: string | null;
          /** Public. WhatsApp number as typed; a wa.me link is derived from it. */
          whatsapp_number: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          store_name?: string;
          shipping_markup?: number;
          shipping_fold_default?: number;
          meta_pixel_id?: string | null;
          meta_capi_token?: string | null;
          meta_test_event_code?: string | null;
          tiktok_pixel_id?: string | null;
          tiktok_api_token?: string | null;
          facebook_url?: string | null;
          whatsapp_number?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          store_name?: string;
          shipping_markup?: number;
          shipping_fold_default?: number;
          meta_pixel_id?: string | null;
          meta_capi_token?: string | null;
          meta_test_event_code?: string | null;
          tiktok_pixel_id?: string | null;
          tiktok_api_token?: string | null;
          facebook_url?: string | null;
          whatsapp_number?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      webhook_logs: {
        Row: {
          id: number;
          payload: Json;
          received_at: string;
        };
        Insert: {
          id?: number;
          payload: Json;
          received_at?: string;
        };
        Update: {
          id?: number;
          payload?: Json;
          received_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];

export type TablesUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];
