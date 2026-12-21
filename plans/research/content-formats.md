# Content formats and production plans: research (2026-12-22)

Why: June defaulted to text posts on X and only planned video as Instagram Reels. The creator asked June to
propose real content (video, images, diagrams) with production plans. This note is what that design rests on.
Three research passes fetched every source below on 2026-12-22. Labels: **[Official]** platform statement,
**[Data]** third-party study (sample size given), **[Opinion]** one creator or agency. Help Center pages carry no
date; they were read on 2026-12-22. Launch-video studies count launches that got noticed, so they skew high.

## 1. What each platform rewards

### X
- [Official] "Posts with video get 5x the reach and engagement, and 36% of all impressions now go to video."
  Also "short videos play best vertical." https://x.com/XCreators/status/2123886385828684073 (2026-11-20)
- [Official] Full-screen vertical player; "we are a mobile company" (Nikita Bier).
  https://techcrunch.com/2026/02/18/x-continues-to-bet-on-vertical-video-with-its-latest-update/
- [Official] Video Kickstart Bonus pays only for 9:16 videos under 3 min, your own, no other platform's watermark.
  https://help.x.com/en/using-x/video-kickstart-bonus
- [Official] Posts can hold up to 20 photos or videos as a carousel; editor converts horizontal to vertical and
  adds auto-captions. https://techcrunch.com/2026/11/25/xs-latest-update-for-creators-focuses-on-vertical-video
- [Official] Open-sourced ranker predicts dwell time and video watch seconds; fallback weights reply 5.0,
  quote 7.0, DM share 5.0, like 0.708; video minimum 10 s for some signals, completion counted over 30 s.
  https://github.com/xai-org/x-algorithm/blob/main/home-mixer/params/param.rs
- [Official] Links: "post a text/image/video summary" (Musk, https://x.com/elonmusk/status/1915806794393457034);
  links "never deboosted" (Bier, https://x.com/nikitabier/status/2041911302541730237).
  [Data] Non-Premium link posts at about 0% engagement after Mar 2025. https://buffer.com/resources/links-on-x
- [Data] Socialinsider, 3.4M brand posts (Jan–Sep 2026): text-only near the bottom at every follower tier; video
  leads engagement above 10K followers. https://www.socialinsider.io/blog/what-to-post-on-social-media/
- [Data] Buffer, 45M+ posts: X median engagement rate text 3.56%, images 3.40%, video 2.96%, links 2.25%.
  https://buffer.com/resources/data-best-content-format-social-media/
- [Data] Ordinal, 87.5K posts: threads have the best engagement rate (1.89%).
  https://www.tryordinal.com/blog/twitter-analytics
- **Reading:** reach favours video and media; engagement *rate* still favours text on some datasets. June goes
  media-first and keeps text as one option, never the default.

### Instagram
- [Official] Top ranking signals are watch time, likes and sends (Mosseri, 2025-01-22).
  https://www.socialmediatoday.com/news/instagram-shares-algorithm-insights-2025/738034/
- [Official] Reels up to 3 min are recommended; over 3 min are not shown to new audiences.
  https://help.instagram.com/456185931138729
- [Official] Ranking predicts a watch under 3 s and counts skips within 2 s.
  https://transparency.meta.com/features/explaining-ranking/ig-reels-chaining
- [Official] "Hook your audience within the first 3 seconds"; use captions for sound-off viewing.
  https://creators.instagram.com/create-engaging-content
- [Official] Accounts that mostly repost lose recommendations (from 2026-04-30, photos and carousels too).
  https://techcrunch.com/2026/04/30/instagram-restricts-reach-of-content-aggregators-in-new-crackdown/
- [Official] Photorealistic AI content must be labelled; unlabelled posts lose recommendations.
  https://techcrunch.com/2026/12/02/instagram-cracks-down-on-undisclosed-realistic-ai-generated-content/
- [Data] Reels get 36% more reach than carousels; carousels 12% more engagement. https://buffer.com/resources/buffer-data
  Carousels 6.90%, images 4.44%, Reels 3.31% engagement. https://buffer.com/resources/state-of-social-media-engagement-2026/
- [Data] Metricool, 700M posts: "Reels work best for discovery, carousels for engagement."
  https://metricool.com/wp-content/uploads/Instagram-Content-Playbook-2025.pdf
- **Reading:** an Instagram idea is a Reel (reach) or a carousel (engagement), never a caption alone.

## 2. Specs June must use

| | Spec | Source |
|---|---|---|
| X video, free | ≤ 140 s, 512 MB | https://help.x.com/en/using-x/x-videos |
| X video, Premium | up to 4 h web/iOS (10 min Android) | https://help.x.com/en/using-x/premium-longer-videos |
| X upload | 1280×720 or 720×1280, 30/60 fps; vertical max 1080×1920 | https://docs.x.com/x-api/media/quickstart/best-practices |
| X images | single photo between 2:1 and 3:4 shows in full; ≤ 5 MB; 4 per post (20 in the new carousel) | https://help.x.com/articles/20169198 |
| X text | 280 weighted chars (25,000 Premium); a link counts 23 | https://docs.x.com/fundamentals/counting-characters |
| IG Reel | 1.91:1 to 9:16, ≥ 720p, 30 fps; cover can't change after upload | https://help.instagram.com/1038071743007909 |
| IG Reel length | 15–60 s "sweet spot" for tutorials; 3–15 s trends; 60 s–3 min stories | https://about.instagram.com/blog/tips-and-tricks/how-to-make-instagram-reels/ |
| IG grid | tiles are 3:4: keep cover text inside the middle 3:4 | https://thumbnailpeak.com/blog/instagram-reel-cover |
| IG carousel | ≤ 20 items, one orientation; 1:1, 4:5 or 3:4 | https://help.instagram.com/269314186824048 · https://petapixel.com/2025/05/29/instagram-finally-adds-support-for-34-aspect-ratio-photos |
| IG safe zone | no official organic spec; Meta ads guidance: keep top 14%, bottom 35%, sides 6% clear (secondary) | https://launchvideomaker.com/specs/instagram-reels/ |

## 3. Demo and launch videos (founder content)
- [Data] Cutsheet, 69 launch videos: median 85 s (X 83 s); hook at 1.8 s on X, 71% by 3.5 s; product on screen by
  7.8 s; runtime is product UI 34%, people 20%, B-roll 18%, motion 16%, text cards 9%; a new shot every 3.2 s,
  ~85% hard cuts; 54 of 64 end on a graphic card; the most-watched third had people on screen 64% of the time.
  https://cutsheet.studio/insights/launch-video-report
- [Data] Infinite, 194 X launches: a strong hook got ~90× median views; opening on a face beat a text card ~6×;
  16:9 got ~11× the views of 9:16; under 15 s did worst; top quartile median 56 s.
  https://hub.infinite.fast/research/launch-videos
- [Data] Distribb on Indie Hackers, 293 X launches: high-reach median 83 s vs 32 s; 89% of high-reach were 16:9;
  ~7 words by 3 s, ~24 by 10 s; script: what it is → problem → product doing one job → proof (a number) → one CTA.
  https://www.indiehackers.com/post/product-launch-video-7-steps-from-293-x-launches-8ad570fb47
- [Data] Doomers AI, 3,150 launches: 95% horizontal; under 10K followers horizontal median 203K views vs 66K
  vertical; 61–140 s best under 100K followers; founder accounts beat company accounts.
  https://doomers.ai/guides/launch-video-formats
- [Data] Gridd, 3,805 launches: median views video 147.6K, image 87.8K, text 74.4K. https://gridd.agency/launches/report
- [Official] Product Hunt: bold hook → problem/shift → consequences → one-use-case demo → tip → CTA.
  https://producthunt.com/stories/5-pro-tips-for-making-a-great-product-demo-video
- [Opinion] a16z speedrun: founder on screen ~15 s then demo; "comment for invite" CTA; "No one gives a shit
  about a cinematic launch video." https://speedrun.substack.com/p/how-to-make-a-viral-launch-video
- Screen recording craft: cut restarts and dead air first, zoom only when it helps, captions last
  (https://www.techsmith.com/blog/edit-demo-recording/); record the voiceover separately (Distribb above).
- **Reading:** screen demos are 16:9 on X (50–100 s, ≤ 140 s on a free account); face-to-camera clips are 9:16.
  This reconciles X's "vertical" push with the launch data.

## 4. The production process (any creator)
- [Official] Instagram: storyboard "a clear opening, one main idea and a useful ending"; record with a teleprompter;
  trim, cut silences, check captions, keep text in the safe zone.
  https://creators.instagram.com/meta-creator-boost/from-idea-to-reel-with-edits/
- [Official] Three hook types (text, visual, audio), strongest combined; four formats: Common Question, Quick Tip,
  POV, If You. https://creators.instagram.com/meta-creator-boost/hook-them-in-3-seconds
- [Official] YouTube: plan edits while writing and make a shot list. https://www.youtube.com/creators/create/overview/
- A-roll is the main footage (talking to camera, main action); B-roll is everything else, tied to specific lines;
  hold each B-roll shot about ten seconds when filming. https://www.adobe.com/creativecloud/video/discover/b-roll.html
- [Opinion] Package first: the MrBeast guide starts from title and thumbnail
  (https://simonwillison.net/2024/Sep/15/how-to-succeed-in-mrbeast-production/); Colin and Samir finish "Did you
  see that video where…" before filming (https://www.musicbed.com/articles/filmmaking/youtube/the-biggest-mistake-filmmakers-make-with-colin-and-samir).
- [Official] Strong first-frame text "can be just as powerful as a great thumbnail".
  https://about.instagram.com/blog/tips-and-tricks/how-to-make-instagram-reels/
- [Opinion] Repurpose: one core piece → short posts, a ≤ 60 s video, a 5–10 slide carousel (Justin Welsh 1-3-5).
  https://justinwelsh.me/essays/how-1-piece-of-content-becomes-16-the-1-3-5-method
- [Opinion] Repeat a breakout format "with a twist", soon (Paddy Galloway).
  https://x.com/PaddyG96/status/1823378362556924131
- No source gives a decision tree for choosing between formats, or a number of shots per video.

## 5. Diagrams, images and carousels
- [Official-ish] Google technical writing: one paragraph's worth per diagram; split if it needs more than 5 bullets;
  write the caption first. https://developers.google.com/tech-writing/two/illustrations
- [Opinion] One idea per image (Visualize Value, https://visualizevalue.com/perspectives/visual-thinking); one
  accent colour, "above 9 nodes it's probably two diagrams"
  (https://andrew.ooo/posts/diagram-design-review-editorial-diagrams-agent-skill).
- [Official] Nano Banana Pro renders legible text and diagrams; verify data-driven visuals.
  https://blog.google/technology/ai/nano-banana-pro/ · https://blog.google/products/gemini/prompting-tips-nano-banana-pro/
- [Opinion, 1 account] Decorative AI illustrations cut reach 48–65%; proof images (screenshots, charts) +78%.
  https://climbx.so/blog/do-images-hurt-your-reach-on-x
- [Official] Instagram ranks carousels on swipes and cards viewed; DM-share prediction favours informative posts.
  https://transparency.meta.com/features/explaining-ranking/ig-feed
- [Secondary] Mosseri: music carousels can appear in the Reels viewer; a skipped carousel can come back on slide 2.
  https://uppbeat.io/blog/creator-news/whats-working-on-instagram-right-now-carousels-and-sends-says-adam-mosseri

## 6. AI footage
- [Data] Gallup 2026: 62% reject AI-made people or voices even when disclosed; 53% accept AI-made final visuals.
  https://news.gallup.com/poll/713222/americans-aren-sold-businesses-using-advertising.aspx
- [Data] Content suspected as AI-made is rated 48% less trustworthy.
  https://raptive.com/blog/the-ai-stink-is-real-and-its-costing-brands
- [Opinion] An all-AI launch video failed on visible glitches: "Once you spot one glitch it all feels fake."
  https://x.com/marckohlbrugge/status/2131076879243489534
- [Data] A founder manifesto mixing stylized AI B-roll, kinetic type and a short UI demo got 14.4M views.
  https://cutsheet.studio/launch-videos/hyperagent-founding-500-launch-video-2026
- **Reading:** AI clips are for stylized or metaphor B-roll, never for the product's real behaviour or a
  real-looking person.

## 7. Higgsfield (what June can make)
Third-party and Higgsfield marketing sources; verify against the live `tools/list` before building.
- Tools include `generate_image`, `generate_video`, `media_upload`/`media_confirm`, `models_explore`, `job_status`,
  `balance`; cost preflight with `params.get_cost: true`.
  https://github.com/maddoherty23/higgsfield-claude-code/blob/main/skills/higgsfield-mcp/reference.md ·
  https://github.com/pixelab-ch/higgsfield-skills/blob/main/shared/mcp-tools.md
- Seedance 2.0 aspect ratios include 16:9, 9:16, 1:1, 4:3, 3:4, 21:9; 4–15 s. Nano Banana Pro: 1:1 to 21:9 incl.
  4:5, 3:4, 16:9, 9:16; "text + diagrams". (Same sources.)
- Higgsfield's own blog: images up to 4K, video expand to 9:16 or 16:9, Seedance 2.5 can edit or extend an
  uploaded video. https://higgsfield.ai/blog/Generate-AI-Videos-From-Claude-with-Higgsfield-MCP

## 8. Podcast and interview clips, and frames by content (added 2026-12-22)
Mostly vendor guides (QuickReel, podswitch), so treat these as practice rather than platform policy. YouTube's
help page is official.
- [Vendor] On X, landscape and square play natively in the timeline; vertical plays in the full-screen
  Immersive Media Viewer. Export MP4 H.264 at 1080p, because 4K is downscaled.
  https://quickreel.io/blog/podcast-clips-for-x-twitter
- [Vendor] Keep 16:9 when "the content is horizontal": a screen-share demo, a two-shot where both speakers must
  stay in frame, a diagram or slide. Otherwise use 9:16 for Reels and Shorts.
  https://quickreel.io/blog/aspect-ratio-cheat-sheet-by-platform ·
  https://quickreel.io/blog/vertical-vs-horizontal-podcast-clips
- [Vendor] Two speakers in 9:16: stack them for back-and-forth, follow the active speaker for one person's
  answer. https://quickreel.io/blog/frame-two-speakers-vertical-video
- [Vendor] Usual exports are 1080×1920, 1080×1080 and 1920×1080; keep clips under 3 minutes.
  https://www.usepodswitch.com/blog/podcast-clip-aspect-ratio-and-length
- [Official] YouTube recommends at least 1280×720 for 16:9 and no letterboxing.
  https://support.google.com/youtube/answer/4603579
- [Official] Instagram Reels accept 1.91:1 to 9:16, at least 720p and 30 fps. https://help.instagram.com/1038071743007909
