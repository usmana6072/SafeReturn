import type { Metadata } from "next";
import { getLanguage } from "../lib/i18n";
import "./globals.css";
import "./motion.css";
import "./design-system.css";
import { interFont, urduFont } from "./fonts";
import { siteBaseUrl } from "../lib/site-url";

export const metadata: Metadata = {
  metadataBase: new URL(siteBaseUrl()),
  title: "SafeReturn | Stay connected to what matters",
  description: "Lost & Found and Emergency / ICE QR stickers. Each item has its own editable profile, so a finder or someone helping can reach the details you choose to share.",
  applicationName: "SafeReturn",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32", type: "image/x-icon" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: "SafeReturn | Stay connected to what matters",
    description: "Lost & Found and Emergency / ICE QR stickers. Each item has its own editable profile, so a finder or someone helping can reach the details you choose to share.",
    siteName: "SafeReturn",
    type: "website",
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const language = await getLanguage();
  return <html lang={language} dir={language === "ur" ? "rtl" : "ltr"} className={`${interFont.variable} ${urduFont.variable}`}><body>{children}</body></html>;
}
