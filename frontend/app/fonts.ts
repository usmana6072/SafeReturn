import { Inter, Noto_Nastaliq_Urdu } from "next/font/google";

// Customer-facing typography (UI refresh, Phase 1). Only CSS variables are exposed;
// they are consumed exclusively inside the `.sr-theme` scope (app/design-system.css),
// so the admin portal's typography is unaffected.
export const interFont = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--sr-font-inter",
});

export const urduFont = Noto_Nastaliq_Urdu({
  subsets: ["arabic"],
  display: "swap",
  preload: false,
  variable: "--sr-font-nastaliq",
});
