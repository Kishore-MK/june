// Types the build-time module written by scripts/embed-ui.mjs (gitignored, absent on a clean
// checkout), so `tsc --noEmit` passes before `npm run build:ui` has run.
declare module "@/mcp/generated/card-html" {
  export const CARD_HTML: string;
}
