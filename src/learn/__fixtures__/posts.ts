/**
 * Scrubbed, synthetic posts for tests. No real people, handles or keys.
 */
import type { Post } from "@/core/contracts";

let seq = 0;

export function makePost(over: Partial<Post> & { likes?: number; comments?: number }): Post {
  seq += 1;
  const { likes, comments, ...rest } = over;
  const platform = over.platform ?? "x";
  return {
    platform,
    id: over.id ?? `${platform}-${seq}`,
    url: `https://example.com/p/${seq}`,
    author: "demo_creator",
    text: "A plain statement about building things in public that is long enough.",
    // Same hour every day, so posting-hour buckets never split a fixture by accident.
    postedAt: new Date(Date.UTC(2026, 6, 1, 14, 0) + seq * 86_400_000).toISOString(),
    kind: platform === "x" ? "post" : "image",
    metrics: { likes: likes ?? 40, comments: comments ?? 0, shares: 0, views: null },
    ...rest,
  };
}

/** Same hour of day (14:00 UTC) on consecutive days, so hour buckets never split the set. */
export function dayAt(day: number, hourUtc = 14): string {
  return new Date(Date.UTC(2026, 11, day, hourUtc, 0)).toISOString();
}

/** Mid-length statements (100–200 chars, no numbers, no emoji, no "I" opener). */
export const STATEMENTS = [
  "Shipping small things often beats shipping one big thing rarely, and the feedback loop stays honest for everyone involved.",
  "Good documentation is a product feature, not an afterthought, and users notice it every single time they get stuck somewhere.",
  "The best onboarding is the one nobody notices because everything simply works on the very first try without a manual.",
  "Most performance problems are really data problems wearing a costume, so look at the queries first and the code second.",
  "Naming things well is half of software design, and the other half is deleting the things you named once they stop helping.",
  "A calm on-call rotation is the clearest sign of a healthy engineering culture that respects people and their weekends.",
  "Developer tools win when they remove a step, not when they add a dashboard that nobody really opens after the first week.",
  "Fast feedback from real users is worth more than a perfect roadmap written alone in a quiet room far away from customers.",
];

/** Same shape as STATEMENTS but ending with a question. */
export const QUESTIONS = [
  "What is the one tool you would never give up, even if a shinier replacement came out next week with a huge launch party?",
  "Which part of your stack would you rewrite first if you had a free month, no deadlines at all and nobody asking for updates?",
  "How do you decide when a side project is done enough to show the world and ask strangers for real, honest feedback on it?",
  "What did you learn the hard way about shipping that you wish someone had told you much earlier in your career as a builder?",
  "Which habit made the biggest difference to your focus this year, and how long did it take before it finally started to stick?",
  "Where do you find honest feedback on early ideas before they turn into months of quiet building that nobody ends up using?",
];

/**
 * 12 X posts: 5 questions doing ~3× better than 7 statements. Every other feature is constant,
 * so the only pattern is "ends with a question".
 */
export function questionWinsFixture(): Post[] {
  const qs = QUESTIONS.slice(0, 5).map((text, i) =>
    makePost({ id: `q${i}`, text, likes: 110 + i * 10, postedAt: dayAt(1 + i * 2) }),
  );
  const ss = STATEMENTS.slice(0, 7).map((text, i) =>
    makePost({ id: `s${i}`, text, likes: 35 + i * 2, postedAt: dayAt(2 + i * 2) }),
  );
  return [...qs, ...ss];
}
