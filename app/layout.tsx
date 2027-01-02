import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import "./globals.css";
import { defaultLocale, direction } from "@/i18n/config";
import Providers from "@/components/Providers";
import PixelScripts from "@/components/marketing/PixelScripts";
import AttributionCapture from "@/components/AttributionCapture";

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  variable: "--font-cairo",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "TradeMart | متجرك الإلكتروني",
    template: "%s | TradeMart",
  },
  description:
    "TradeMart — متجرك الإلكتروني للتسوّق أونلاين بأسعار تنافسية وتوصيل سريع.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ff6b35",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang={defaultLocale}
      dir={direction[defaultLocale]}
      className={`${cairo.variable} h-full antialiased`}
    >
      <head>
        {/*
          Meta / TikTok browser pixels, FIRST in <head> — deliberately.
          The snippet used to sit at the end of <body>, so the browser had to
          download and parse the whole page (on /lp/chair that includes ~143k
          chars of base64 use-images) before fbq('init')/PageView even ran;
          on iPhone Safari that delay lost landing-page views. In <head> the
          init + first PageView queue immediately while the body still
          streams. Server Component, so only the two Pixel IDs are
          interpolated — the access tokens stay on the server. Renders
          nothing at all when neither platform is configured, and the
          snippet's own guard (if(f.fbq)return) plus TrackingProvider
          skipping its first render keep PageView firing exactly once.
        */}
        <PixelScripts />
      </head>
      <body
        className="flex min-h-full flex-col bg-cream text-navy"
        suppressHydrationWarning
      >
        <AttributionCapture />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
