import { ImageResponse } from "next/og";
import { siteBaseUrl } from "@/site/install";

export const alt = "June: know what to post, every day. Your posting buddy inside Claude.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#0a0a0a";
const MUTED = "#6b6b6b";

// Monochrome, like the site (plans/12-monochrome-design.md). Uses next/og's bundled default font,
// so nothing is downloaded. Static: generated at build time.
export default async function Image() {
  const host = new URL(siteBaseUrl()).host;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "64px 72px",
        backgroundColor: "#f2f2f2",
        color: INK,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" rx="18" fill={INK} />
            <path
              d="M37 17v20.5a9 9 0 0 1-18 0"
              fill="none"
              stroke="#ffffff"
              strokeWidth="7"
              strokeLinecap="round"
            />
          </svg>
          <div style={{ marginLeft: 20, fontSize: 44, letterSpacing: -2 }}>June</div>
        </div>
        <div style={{ display: "flex", fontSize: 26, color: MUTED }}>{host}</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 128, lineHeight: 0.95, letterSpacing: -7 }}>
          Know what to post.
        </div>
        <div
          style={{
            display: "flex",
            fontSize: 128,
            lineHeight: 0.95,
            letterSpacing: -7,
            color: MUTED,
          }}
        >
          Every day.
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", fontSize: 30, color: "#3a3a3a" }}>
          3 ideas a day for X and Instagram, inside Claude.
        </div>
        <div
          style={{
            display: "flex",
            flexShrink: 0,
            whiteSpace: "nowrap",
            padding: "18px 34px",
            borderRadius: 999,
            backgroundColor: INK,
            color: "#ffffff",
            fontSize: 28,
          }}
        >
          Create your account
        </div>
      </div>
    </div>,
    { ...size },
  );
}
