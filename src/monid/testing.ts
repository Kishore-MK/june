/** Test helpers: a scripted fetch that records every request. Used only by *.test.ts files. */
import type { FetchLike } from "./run";

export interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

export type Reply = Response | ((req: Recorded) => Response | Promise<Response>);

export function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Replies are used in order; the last one repeats. A thrown Error simulates a network failure. */
export function scriptedFetch(replies: (Reply | Error)[]) {
  const calls: Recorded[] = [];
  let i = 0;
  const fetch: FetchLike = async (url, init) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => {
      headers[k] = v;
    });
    const rec: Recorded = {
      url,
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    };
    calls.push(rec);
    const r = replies[Math.min(i++, replies.length - 1)];
    if (r instanceof Error) throw r;
    if (typeof r === "function") return r(rec);
    if (!r) throw new Error("no scripted reply");
    return r.clone();
  };
  return { fetch, calls };
}

/** A clock that only moves when sleep() is called, so polling tests run instantly. */
export function fakeClock(start = Date.parse("2026-12-20T10:00:00Z")) {
  let t = start;
  const slept: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      slept.push(ms);
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
    slept,
  };
}

export const FAKE_KEY = "monid_live_test_not_a_real_key_0000";
