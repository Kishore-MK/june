import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { siteBaseUrl } from "@/site/install";

export const alt = "June: your posting buddy, inside Claude";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  // Fraunces SemiBold (SIL OFL 1.1, see src/site/og/OFL.txt). Static: generated at build time.
  const fraunces = await readFile(join(process.cwd(), "src/site/og/Fraunces-SemiBold.ttf"));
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
        backgroundColor: "#FBF6EE",
        backgroundImage:
          "radial-gradient(circle at 92% 0%, rgba(255,190,100,0.85) 0%, rgba(255,181,71,0.25) 34%, rgba(251,246,238,0) 62%)",
        color: "#1F1A17",
        fontFamily: "Fraunces",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-end" }}>
        <div style={{ fontSize: 230, lineHeight: 0.9, letterSpacing: -9 }}>June</div>
        <div
          style={{
            width: 40,
            height: 40,
            marginLeft: 10,
            marginBottom: 26,
            borderRadius: 40,
            backgroundImage: "linear-gradient(180deg, #FFC25C, #E0531F)",
          }}
        />
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 64, lineHeight: 1.1, letterSpacing: -1.5 }}>
          Your posting buddy,&nbsp;<span style={{ color: "#C2410C" }}>inside Claude.</span>
        </div>
        <div style={{ display: "flex", marginTop: 26, fontSize: 32, color: "#5E544C" }}>
          3 ready posts for X and Instagram, in your voice · {host}
        </div>
      </div>
    </div>,
    {
      ...size,
      fonts: [{ name: "Fraunces", data: fraunces, style: "normal", weight: 600 }],
    },
  );
}
