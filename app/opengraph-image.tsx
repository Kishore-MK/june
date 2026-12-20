import { ImageResponse } from "next/og";
import { siteBaseUrl } from "@/site/install";

export const alt = "June: your posting buddy, inside Claude";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Uses next/og's bundled default font, so nothing is downloaded. Static: generated at build time.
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
        padding: "72px 80px",
        backgroundImage: "linear-gradient(160deg, #FFF3EC 0%, #F7F0FF 52%, #EEF5FF 100%)",
        color: "#17151F",
      }}
    >
      <div style={{ display: "flex", alignItems: "center" }}>
        <svg width="84" height="84" viewBox="0 0 48 48" aria-hidden="true">
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#FF8A4C" />
              <stop offset="1" stopColor="#FF5E8A" />
            </linearGradient>
          </defs>
          <circle cx="24" cy="24" r="24" fill="url(#g)" />
          <path d="M16.5 30.5a7.5 7.5 0 0 1 15 0z" fill="#fff" />
          <path
            d="M12.5 34h23M24 15.5v3.4M14.6 19.6l2.4 2.4M33.4 19.6l-2.4 2.4"
            stroke="#fff"
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
        <div style={{ marginLeft: 22, fontSize: 52, letterSpacing: -1.5 }}>June</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 76, lineHeight: 1.08, letterSpacing: -2.5 }}>
          Your posting buddy, inside Claude.
        </div>
        <div style={{ display: "flex", marginTop: 22, fontSize: 30, color: "#6E6A7C" }}>
          3 ready-to-post ideas for X and Instagram every day, in your voice.
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center" }}>
        <div
          style={{
            display: "flex",
            padding: "18px 36px",
            borderRadius: 999,
            backgroundColor: "#17151F",
            color: "#FFFFFF",
            fontSize: 30,
          }}
        >
          Add June to Claude
        </div>
        <div style={{ display: "flex", marginLeft: 28, fontSize: 28, color: "#6E6A7C" }}>
          {host}
        </div>
      </div>
    </div>,
    { ...size },
  );
}
