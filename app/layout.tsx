import type { Metadata, Viewport } from "next";
import { Fraunces } from "next/font/google";
import type { ReactNode } from "react";
import { siteBaseUrl } from "@/site/install";
import "./globals.css";

const display = Fraunces({
  subsets: ["latin"],
  axes: ["opsz"],
  display: "swap",
  variable: "--font-fraunces",
});

const TITLE = "June: your posting buddy, inside Claude";
const DESCRIPTION =
  "Ask what to post today. Get 3 ready posts for X and Instagram, in your voice. June learns what works for you.";

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(siteBaseUrl()),
    title: { default: TITLE, template: "%s · June" },
    description: DESCRIPTION,
    applicationName: "June",
    icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }] },
    openGraph: {
      type: "website",
      siteName: "June",
      title: TITLE,
      description: DESCRIPTION,
      url: "/",
      locale: "en_US",
    },
    twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
  };
}

export const viewport: Viewport = {
  themeColor: "#fbf6ee",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={display.variable}>
      <body>{children}</body>
    </html>
  );
}
