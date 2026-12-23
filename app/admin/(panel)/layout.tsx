import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import AdminNav from "@/components/admin/AdminNav";

// The panel reads the session cookie and settings rows (including token
// presence). It must never be prerendered or ISR-cached — previously the
// root layout's PixelScripts connection() forced that implicitly; now that
// storefront pages are cacheable, state it explicitly here.
export const dynamic = "force-dynamic";

export default async function AdminPanelLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!(await isAdmin())) {
    redirect("/admin/login");
  }

  return (
    <div className="min-h-screen bg-cream text-navy">
      <AdminNav />
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}