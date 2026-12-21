import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { siteBaseUrl } from "@/site/install";
import "./globals.css";

const TITLE = "June: Claude, 100× better at making content";
const DESCRIPTION =
  "June connects Claude to your posts, live trends, top videos and an AI video studio, so it plans, writes and makes your X posts and Instagram Reels.";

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
