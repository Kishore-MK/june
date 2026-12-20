/**
 * Text helpers shared by the feature extractors, the summaries and draft matching.
 * Post text is untrusted data: these helpers only measure and trim it, they never interpret it.
 */

const URL_RE = /https?:\/\/\S+/giu;
const MENTION_RE = /(^|[^\p{L}\p{N}_])@[\p{L}\p{N}_.]+/gu;
const HASHTAG_RE = /(^|[^\p{L}\p{N}_&])#[\p{L}\p{N}_]+/gu;
// Extended_Pictographic includes ©, ® and ™, which are not emoji in the sense we care about.
const EMOJI_RE = /(?![\u00a9\u00ae\u2122])\p{Extended_Pictographic}/gu;
// C0/C1 control characters except tab and newline.
// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point.
const CONTROL_RE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

export function stripUrls(text: string): string {
  return text.replace(URL_RE, " ");
}

export function hashtagCount(text: string): number {
  return text.match(HASHTAG_RE)?.length ?? 0;
}

export function emojiCount(text: string): number {
  return text.match(EMOJI_RE)?.length ?? 0;
}

/** Length in code points (what a person would count), ignoring links. */
export function visibleLength(text: string): number {
  return [...stripUrls(text).replace(/\s+/g, " ").trim()].length;
}

/** Removes control characters and trims. Keeps line breaks, which carry voice. */
export function cleanText(text: string): string {
  return text.replace(CONTROL_RE, "").replace(/\r\n?/g, "\n").trim();
}

/**
 * Trims to at most `max` UTF-16 code units (what zod's `.max` counts), ending with "…" when cut,
 * without splitting a surrogate pair.
 */
export function trimText(text: string, max: number): string {
  const clean = cleanText(text);
  if (clean.length <= max) return clean;
  let cut = clean.slice(0, Math.max(0, max - 1));
  if (/[\ud800-\udbff]$/.test(cut)) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Text with links, mentions and trailing hashtag blocks removed, for "how does it end" checks. */
export function bodyText(text: string): string {
  let t = stripUrls(cleanText(text)).trimEnd();
  // Drop trailing hashtags/mentions (a common Instagram caption footer), one token at a time.
  const trailingTag = /(?:^|\s)[#@][\p{L}\p{N}_.]+\s*$/u;
  while (trailingTag.test(t)) t = t.replace(trailingTag, "").trimEnd();
  return t;
}

/** Lowercased text for topic matching. */
export function lower(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

/**
 * Normalized text for fuzzy matching a draft against a published post: lowercase, no links,
 * mentions, hashtags, emoji or punctuation, single spaces.
 */
export function normalizeForMatch(text: string): string {
  return lower(text)
    .replace(URL_RE, " ")
    .replace(MENTION_RE, "$1 ")
    .replace(HASHTAG_RE, "$1 ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Character trigrams of a normalized string, padded so word edges count. */
export function trigrams(normalized: string): Set<string> {
  const s = ` ${normalized} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3));
  return out;
}

/** Jaccard similarity of two sets (|A∩B| / |A∪B|); 0 when both are empty. */
export function jaccard<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const x of small) if (big.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}
