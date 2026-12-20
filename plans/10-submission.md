# 10 · Burn The Chat submission

Facts are from burnthechat.com, saved and re-read on 2026-12-20.

## Rules that matter

- **Deadline:** entries close Sun Dec 20, 11:59 PM PT, which is **Mon Dec 21, 1:29 PM IST**. Voting closes Dec 21 and winners are announced Dec 22.
- **What to submit:** a name, one line on what it does, the track, a repo link and a demo video of about a minute. A link to try it is optional for the Application track. _"Does it need to be deployed? No. A demo video is enough for every track."_
- **Counting the entry:** save the build on the site, then post it publicly on X or LinkedIn tagging **@openuidev / OpenUI** with the project link. The post is verified before the entry counts.
- **Track: Application.** It is judged on **Usefulness** (solves a real problem), **Interface fit** (the right screen for each answer) and **Polish** (feels finished). The page adds: "You tap and click through it, not just type."
- **Best Use of Monid: $1,500 cash**, open to every track. _"Select Best Use of Monid on your entry and show it in your demo."_ It can be won alongside a track prize.
- **Hottest Build (PS5 Pro):** most upvotes on the leaderboard, one vote per person per build. Fake votes get a build disqualified.
- **Credits:** builders get $10 of Monid credit through a shared claim form after registering on burnthechat.com. Separately, new Monid accounts get $1 free.

## Owner checklist (in order)

1. Register on burnthechat.com, then claim the $10 Monid builder credit.
2. Create a Monid API key and put it in `june/.env.local` as `MONID_API_KEY=…`.
3. Deploy: Vercel with Neon at june.kishrex.com (see plans/08). If Vercel isn't ready in time, use the fallback: a temporary public HTTPS tunnel from Docker for the recording. Claude only needs a reachable URL, and the card's sandbox domain is derived from whatever URL is used.
4. Record the demo. The script is below.
5. Repo visibility: the repo is private. Judges may need access to read the code. Either make it public right before submitting or add the judges as collaborators. This is the owner's call.
6. Submit on burnthechat.com:
   - **Name:** June
   - **One line:** "A posting buddy inside Claude: ask what to post, get 3 ready posts for X and Instagram in your voice, and June learns what works for you."
   - **Track:** Application
   - Select **Best Use of Monid**
   - Repo link, video, and try-it link `https://june.kishrex.com`
7. Post on X (draft below), tag @openuidev, and paste the post link into the entry.

## Demo video script (about 60 seconds)

- **0:00–0:08 Hook.** On the landing page: "Creators already pay for Claude. June turns it into a posting buddy that learns what works for you." Tap **Add June to Claude**.
- **0:08–0:18 Setup in two taps.** Claude's Add dialog opens prefilled. Tap Add, then Connect, paste the Monid key, enter the handles, tap Connect June. Say: "One box. No settings."
- **0:18–0:35 The ask.** Type "what should I post today?". June reads your recent X and Instagram posts and what's trending in your niche, live through **Monid** (call this out on screen). The **June card** renders: 3 ideas, each with a score, a trend chip and a one-line reason.
- **0:35–0:48 Tap, don't type.** Toggle between X and IG, tap **Spicier** (the idea rewrites), tap **Post on X** (X opens with the text filled in), tap **Kill** on one idea.
- **0:48–0:58 The hook.** The "June noticed: posts that end with a question get 2.1× your usual engagement" strip appears. Tap **Yes**, and say "Next time, June remembers."
- **0:58–1:00 Close.** "June. Built on OpenUI and Monid, inside the AI you already pay for."

## X post draft

> Meet June 🌞 a posting buddy that lives inside Claude.
>
> Ask "what should I post today?" and get 3 ready posts for X and Instagram, in your voice, riding what's trending in your niche.
>
> It reads your real numbers via @monid_ai and learns what works for you. Rendered with OpenUI.
>
> Built for #BurnTheChat @openuidev
> [video] [link]

Check Monid's real X handle before posting. Don't guess it.
