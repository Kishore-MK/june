import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { siteBaseUrl } from "@/site/install";
import "./globals.css";

const TITLE = "June: your posting buddy, inside Claude";
const DESCRIPTION =
  "3 ready-to-post ideas for X and Instagram every day, in your voice. June learns what works for you.";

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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f2" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
