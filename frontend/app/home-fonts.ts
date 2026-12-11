import { Instrument_Serif } from "next/font/google";

// Homepage-only display face. Exposed as a CSS variable consumed inside `.home-page`
// (app/home.css), so no other route or portal changes typography.
export const homeDisplayFont = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  display: "swap",
  variable: "--home-font-display",
});
