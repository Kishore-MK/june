import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadAccount, signInLimits } from "@/auth/accounts";
import { baseUrl } from "@/auth/config";
import { upsertCreator } from "@/auth/creators";
import { decryptSecret, keyLookup } from "@/auth/crypto";
import { readSession, SESSION_COOKIE } from "@/auth/sessions";
import { db, schema } from "@/db/client";
import { POST as signInPOST } from "../../../app/auth/sign-in/route";
import { POST as signOutPOST } from "../../../app/auth/sign-out/route";
import { POST as signUpPOST } from "../../../app/auth/sign-up/route";
import { createSetupHandler } from "./handlers";

const hasDb = Boolean(process.env.DATABASE_URL);
const PASSWORD = "plum kettle river 42";
const ORIGIN = () => new URL(baseUrl()).origin;

describe.skipIf(!hasDb)("June accounts on the web", () => {
  const usernames: string[] = [];
  const keys: string[] = [];
  const legacyIds: string[] = [];

  beforeEach(() => signInLimits.reset());

  afterAll(async () => {
    const t = schema.creators;
    if (usernames.length) await db().delete(t).where(inArray(t.username, usernames));
    if (keys.length)
      await db()
        .delete(t)
        .where(inArray(t.monidKeyLookup, keys.map(keyLookup)));
    if (legacyIds.length) await db().delete(t).where(inArray(t.id, legacyIds));
    await db().$client.end({ timeout: 5 });
  });

  const uname = () => {
    const u = `w${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    usernames.push(u);
    return u;
  };
  const fakeKey = (tag = "ok") => {
    const k = `fake_monid_${tag}_${randomUUID()}`;
    keys.push(k);
    return k;
  };

  function post(
    handler: (req: Request) => Promise<Response>,
    path: string,
    fields: Record<string, string>,
    opts: { cookie?: string; origin?: string; ip?: string } = {},
  ) {
    const headers: Record<string, string> = {
      origin: opts.origin ?? ORIGIN(),
      "content-type": "application/x-www-form-urlencoded",
      "x-forwarded-for": opts.ip ?? `10.1.0.${Math.floor(Math.random() * 200)}`,
    };
    if (opts.cookie) headers.cookie = opts.cookie;
    return handler(
      new Request(`${baseUrl()}${path}`, {
        method: "POST",
        headers,
        body: new URLSearchParams(fields).toString(),
      }),
    );
  }

  const cookieOf = (res: Response) => res.headers.get("set-cookie") ?? "";
  const tokenOf = (res: Response) => cookieOf(res).split(";")[0]?.split("=")[1] ?? "";
  const location = (res: Response) => res.headers.get("location") ?? "";

  async function signUp(username = uname(), name = "Mia Chen") {
    const res = await post(signUpPOST, "/auth/sign-up", { name, username, password: PASSWORD });
    return { res, username, token: tokenOf(res), cookie: `${SESSION_COOKIE}=${tokenOf(res)}` };
  }

  // Monid's whoami is faked: keys containing "revoked" are refused, "slow" never answers.
  const setupPOST = createSetupHandler({
    timeoutMs: 50,
    validateKey: async (k) =>
      k.includes("slow")
        ? new Promise(() => {})
        : k.includes("revoked")
          ? { ok: false, reason: "revoked" }
          : { ok: true },
  });
  const setup = (cookie: string, fields: Record<string, string>) =>
    post(setupPOST, "/auth/setup", fields, { cookie });

  it("sign-up creates the account and a server-side session cookie", async () => {
    const { res, username, token } = await signUp(undefined, "  Mia   Chen ");
    expect(res.status).toBe(303);
    expect(location(res)).toBe(`${baseUrl()}/dashboard`);
    const cookie = cookieOf(res);
    expect(cookie).toContain(`${SESSION_COOKIE}=`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).not.toContain(PASSWORD);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const creatorId = await readSession(token);
    const [row] = await db()
      .select()
      .from(schema.creators)
      .where(eq(schema.creators.username, username));
    expect(row?.id).toBe(creatorId);
    expect(row?.name).toBe("Mia Chen");
    expect(row?.passwordHash?.startsWith("scrypt$")).toBe(true);
    expect(row?.passwordHash).not.toContain(PASSWORD);
    expect(row?.monidKeyEnc).toBeNull();
    // Only the token's hash is stored.
    const sessions = await db()
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.creatorId, creatorId ?? ""));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.tokenHash).not.toBe(token);
  });

  it("refuses a taken username (any case), bad fields and other sites", async () => {
    const { username } = await signUp();
    const dup = await post(signUpPOST, "/auth/sign-up", {
      name: "Other",
      username: username.toUpperCase(),
      password: PASSWORD,
    });
    expect(location(dup)).toContain("/signup?error=taken");
    expect(location(dup)).not.toContain("plum");
    expect(dup.headers.get("set-cookie")).toBeNull();

    const cases: [Record<string, string>, string][] = [
      [{ name: "", username: "fine_name", password: PASSWORD }, "name"],
      [{ name: "A", username: "no spaces", password: PASSWORD }, "username"],
      [{ name: "A", username: "short_pw", password: "only twelve!" }, "short"],
      [{ name: "A", username: "common_pw", password: "123456789012345" }, "common"],
    ];
    for (const [fields, code] of cases) {
      const res = await post(signUpPOST, "/auth/sign-up", fields);
      expect(location(res)).toContain(`/signup?error=${code}`);
      expect(location(res)).not.toContain("plum");
      expect(location(res)).not.toContain("123456789012345");
      expect(res.headers.get("set-cookie")).toBeNull();
    }
    const evil = await post(
      signUpPOST,
      "/auth/sign-up",
      { name: "A", username: uname(), password: PASSWORD },
      { origin: "https://evil.example" },
    );
    expect(location(evil)).toBe(`${baseUrl()}/signup?error=expired`);
  });

  it("sign-in: one generic error for a wrong password or unknown user, then throttles", async () => {
    const { username } = await signUp();
    const wrong = await post(signInPOST, "/auth/sign-in", {
      username,
      password: "definitely not it at all",
    });
    expect(location(wrong)).toBe(`${baseUrl()}/signin?error=wrong&username=${username}`);
    expect(wrong.headers.get("set-cookie")).toBeNull();
    const nobody = await post(signInPOST, "/auth/sign-in", {
      username: "nobody_here_123",
      password: PASSWORD,
    });
    expect(location(nobody)).toContain("error=wrong");

    const ok = await post(signInPOST, "/auth/sign-in", { username, password: PASSWORD });
    expect(location(ok)).toBe(`${baseUrl()}/dashboard`);
    expect(await readSession(tokenOf(ok))).toBeTruthy();

    // Per username: 5 tries, even from different IPs.
    signInLimits.reset();
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await post(
        signInPOST,
        "/auth/sign-in",
        { username, password: `wrong guess ${i} here!` },
        { ip: `10.9.0.${i}` },
      );
      codes.push(new URL(location(res)).searchParams.get("error") ?? "");
    }
    expect(codes.slice(0, 5)).toEqual(Array(5).fill("wrong"));
    expect(codes[5]).toBe("slow");
    // About ten scrypt runs (ln=17, 128 MiB each): close to 5 s on a shared CI runner.
  }, 30_000);

  it("sign-out deletes the session, so the old cookie stops working", async () => {
    const { token, cookie } = await signUp();
    expect(await readSession(token)).toBeTruthy();
    const res = await post(signOutPOST, "/auth/sign-out", {}, { cookie });
    expect(location(res)).toBe(`${baseUrl()}/signin?done=signed-out`);
    expect(cookieOf(res)).toContain("Max-Age=0");
    expect(await readSession(token)).toBeNull();
  });

  const ANSWERS = {
    topics: "Home coffee, small-batch roasting",
    audience: "People who want better coffee at home",
    goal: "grow",
    cadence_x: "7",
    cadence_ig: "3",
    main_platform: "both",
  };
  /** Form fields with tone picked twice (checkboxes repeat the name). */
  const form = (fields: Record<string, string>, tones: string[] = ["warm", "nerdy"]) => {
    const p = new URLSearchParams(fields);
    for (const t of tones) p.append("tone", t);
    return p;
  };
  const setupForm = (cookie: string, body: URLSearchParams) =>
    setupPOST(
      new Request(`${baseUrl()}/auth/setup`, {
        method: "POST",
        headers: {
          origin: ORIGIN(),
          cookie,
          "content-type": "application/x-www-form-urlencoded",
          "x-forwarded-for": "10.2.0.1",
        },
        body: body.toString(),
      }),
    );

  it("Finish setup saves handles and answers, with no Monid key, then asks to connect Monid", async () => {
    const { token, cookie } = await signUp();
    const id = (await readSession(token)) ?? "";

    // No handle and not starting fresh: sent back, with what they typed (never a key).
    const none = location(await setupForm(cookie, form({ ...ANSWERS })));
    expect(none).toContain("/dashboard?error=handles");
    expect(none).toContain("topics=Home+coffee");
    expect(none).toContain("tone=warm%2Cnerdy");
    // Questions are optional: leaving them out never blocks setup.
    const noTone = location(await setupForm(cookie, form({ ...ANSWERS, x_handle: "mia" }, [])));
    expect(noTone).toBe(`${baseUrl()}/dashboard?setup=monid`);
    const tooLong = location(
      await setupForm(cookie, form({ ...ANSWERS, topics: "x".repeat(201), x_handle: "mia" })),
    );
    expect(tooLong).toContain("error=topics");

    const res = await setupForm(
      cookie,
      form({ ...ANSWERS, x_handle: "@Mia_Posts", ig_handle: "" }),
    );
    expect(location(res)).toBe(`${baseUrl()}/dashboard?setup=monid`);
    const [row] = await db().select().from(schema.creators).where(eq(schema.creators.id, id));
    expect(row?.xHandle).toBe("mia_posts");
    expect(row?.igHandle).toBeNull();
    expect(row?.monidKeyEnc).toBeNull();
    expect(row?.onboarding).toEqual({
      topics: "Home coffee, small-batch roasting",
      audience: "People who want better coffee at home",
      goal: "grow",
      cadence: { x: 7, instagram: 3 },
      tone: ["warm", "nerdy"],
      mainPlatform: "both",
      startingFresh: false,
    });
    const account = await loadAccount(id);
    expect(account?.ready).toBe(true);
    expect(account?.onboarding?.goal).toBe("grow");

    // Settings: change the answers and the handles.
    const saved = await setupForm(
      cookie,
      form({ ...ANSWERS, from: "settings", ig_handle: "mia.ig", goal: "sell" }, ["bold"]),
    );
    expect(location(saved)).toBe(`${baseUrl()}/dashboard/settings?done=saved`);
    const after = await loadAccount(id);
    expect(after?.igHandle).toBe("mia.ig");
    expect(after?.xHandle).toBeNull();
    expect(after?.onboarding?.goal).toBe("sell");
    expect(after?.onboarding?.tone).toEqual(["bold"]);
  });

  it("starting fresh needs no handle", async () => {
    const { token, cookie } = await signUp();
    const id = (await readSession(token)) ?? "";
    const res = await setupForm(cookie, form({ ...ANSWERS, starting_fresh: "on" }));
    expect(location(res)).toBe(`${baseUrl()}/dashboard?setup=monid`);
    const account = await loadAccount(id);
    expect(account?.startingFresh).toBe(true);
    expect(account?.ready).toBe(true);
    expect(account?.xHandle).toBeNull();
    expect(account?.onboarding?.startingFresh).toBe(true);
  });

  it("legacy claim (Settings): an old key-only account moves onto the new login and keeps its data", async () => {
    const key = fakeKey();
    const legacy = await upsertCreator({ monidApiKey: key, xHandle: "old_x" });
    legacyIds.push(legacy.id);
    await db()
      .insert(schema.rules)
      .values({ creatorId: legacy.id, text: "Keep it short", status: "active" });

    const { username, token, cookie } = await signUp(undefined, "Owner");
    const newId = (await readSession(token)) ?? "";
    expect(newId).not.toBe(legacy.id);
    // They answered the questions on the new login first.
    await setupForm(cookie, form({ ...ANSWERS, starting_fresh: "on" }));

    // A rejected or unreachable key is explained and never echoed.
    const revoked = fakeKey("revoked");
    const r = await setup(cookie, { from: "settings", step: "legacy", monid_key: revoked });
    expect(location(r)).toBe(`${baseUrl()}/dashboard/settings?error=key_rejected`);
    const slow = await setup(cookie, {
      from: "settings",
      step: "legacy",
      monid_key: fakeKey("slow"),
    });
    expect(location(slow)).toContain("error=monid");
    expect(location(await setup(cookie, { step: "legacy", monid_key: "" }))).toContain(
      "error=key_missing",
    );

    const res = await setup(cookie, { from: "settings", step: "legacy", monid_key: key });
    expect(location(res)).toBe(`${baseUrl()}/dashboard/settings?done=moved`);
    // Same cookie, now pointing at the old row.
    expect(await readSession(token)).toBe(legacy.id);
    const [row] = await db()
      .select()
      .from(schema.creators)
      .where(eq(schema.creators.id, legacy.id));
    expect(row?.username).toBe(username);
    expect(row?.name).toBe("Owner");
    expect(row?.passwordHash?.startsWith("scrypt$")).toBe(true);
    expect(row?.xHandle).toBe("old_x"); // the new login had no handle, so the old one stays
    expect((row?.onboarding as { topics?: string } | null)?.topics).toBe(ANSWERS.topics);
    expect(decryptSecret(row?.monidKeyEnc ?? "")).toBe(key);
    expect(row?.monidKeyLookup).toBe(keyLookup(key));
    const gone = await db().select().from(schema.creators).where(eq(schema.creators.id, newId));
    expect(gone).toHaveLength(0);
    const rules = await db()
      .select()
      .from(schema.rules)
      .where(eq(schema.rules.creatorId, legacy.id));
    expect(rules.map((r) => r.text)).toEqual(["Keep it short"]);

    // And the password now opens the old account.
    const again = await post(signInPOST, "/auth/sign-in", { username, password: PASSWORD });
    expect(await readSession(tokenOf(again))).toBe(legacy.id);
  });

  it("legacy claim refuses a key that is already on an account with a password", async () => {
    const key = fakeKey();
    const a = await signUp();
    expect(
      location(await setup(a.cookie, { from: "settings", step: "legacy", monid_key: key })),
    ).toContain("/dashboard/settings?done=saved");
    const b = await signUp();
    const res = await setup(b.cookie, { from: "settings", step: "legacy", monid_key: key });
    expect(location(res)).toBe(`${baseUrl()}/dashboard/settings?error=key_taken`);
    expect(location(res)).not.toContain(key);
    const bId = (await readSession(b.token)) ?? "";
    const [row] = await db().select().from(schema.creators).where(eq(schema.creators.id, bId));
    expect(row?.monidKeyLookup).toBeNull();
    expect(await readSession(a.token)).not.toBe(bId);
  });

  it("setup needs a signed-in session and a same-origin form", async () => {
    const anon = await post(setupPOST, "/auth/setup", { ...ANSWERS, tone: "warm", x_handle: "x" });
    expect(location(anon)).toBe(`${baseUrl()}/signin`);
    const { cookie } = await signUp();
    const evil = await post(
      setupPOST,
      "/auth/setup",
      { ...ANSWERS, tone: "warm", x_handle: "x" },
      { cookie, origin: "https://evil.example" },
    );
    expect(location(evil)).toBe(`${baseUrl()}/dashboard`);
  });
});
