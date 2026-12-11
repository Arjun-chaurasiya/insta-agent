# 🚀 Autonomous AI Media Studio & Growth Flywheel (`insta-agent`)

A fully autonomous, multi-channel AI content generation, video animation, and social media growth engine running on **GitHub Actions**, powered by **Google Gemini**, **FFmpeg**, **Canvas**, **Edge TTS**, and the **Meta Graph API (v22.0)**.

---

## 📺 Active Automated Channels

| Channel | Handle | Content Niche | Schedule | Pipeline Format |
| :--- | :--- | :--- | :--- | :--- |
| **Tech & Memes** | [`@officeseghartak97`](https://www.instagram.com/officeseghartak97/) | Daily Tech News, AI Hacks, Developer Relatable Memes | Daily at 08:00 UTC | Multi-Scene 9:16 Reel or 4:5 Meme Card |
| **Hindi Stories** | [`@kahanikiduniya58`](https://www.instagram.com/kahanikiduniya58/) | Illustrated Hindi Stories from StoryWeaver (CC-BY 4.0) | Hourly | 4-Scene Animated Narrative + 54px Bold Synced Text |

---

## ⚡ Reelsmith: AI Content Strategist & Growth Engine

Reelsmith operates as a senior digital content strategist, video producer, and DevOps agent:

```
                                  REELSMITH ORCHESTRATOR
                              (npm run reelsmith / Dashboard)
                                            │
       ┌───────────────────────┬────────────┴───────────┬───────────────────────┐
       ▼                       ▼                        ▼                       ▼
   PHASE 1                 PHASE 2                  PHASE 3                 PHASE 4
Performance &          Trend Scout &            Video Creation          Autonomous GitHub
Analytics Engine        Hook Matrix                 Studio                Self-Improver
 (Meta API v22.0)    (A/B/C Hook Testing)     (Multi-Scene Reels)     (Hourly to master)
       │                       │                        │                       │
       └───────────────────────┼────────────────────────┴───────────────────────┘
                               ▼
                            PHASE 5
                   Interactive Web Dashboard
                 (http://localhost:3000 / Express)
```

### 1. Performance Analytics Engine (`src/reelsmith/analyzer/`)
* Fetches live metrics via Meta Graph API v22.0 (likes, comments, reach, impressions, engagement rates).
* AI Hook Evaluator (`hook-evaluator.ts`) scores opening lines (0-100) and predicts viewer retention.
* Historical logs saved to `data/reelsmith/performance_history.json`.

### 2. Trend Scout & Hook Matrix (`src/reelsmith/research/`)
* Scrapes real-time signals from Hacker News API, Reddit, and public tech feeds.
* Generates 3 competing psychological hook variations for every topic:
  * **Hook A (Curiosity):** Withholds crucial information to force watch time.
  * **Hook B (Shock / Contrarian):** Pattern interrupt challenging common assumptions.
  * **Hook C (Relatable POV):** Workplace & daily life empathy connection.
* Cross-checks claims with AI Fact-Checker (`fact-checker.ts`).

### 3. Video Studio & Pacing Engine (`src/reelsmith/engine/`)
* Renders 9:16 vertical video reels with Ken Burns camera zoom (`zoompan`), audio-synced text pop-in at 0.35s, and animated progress bars.
* Automatically upmixes voiceovers to **44.1 kHz stereo AAC** with `volume=2.2` boost (+6.8dB) for mobile speakers.
* Manages pre-generated draft reels in `data/reelsmith/drafts/`.

### 4. Autonomous GitHub Self-Improver (`src/reelsmith/devops/`)
* Runs an automated self-enhancement loop **every 1 hour** on GitHub Actions (`.github/workflows/reelsmith-improver.yml`).
* Evaluates the repository codebase with Gemini AI for viral retention hooks, performance, and code quality.
* Validates changes with `npm run build && npm test` (100% test passing required).
* Automatically commits and pushes verified improvements directly to `master` so the next scheduled run immediately uses the latest code.
* Logs all improvements to `reports/REELSMITH_IMPROVEMENTS.md`.

### 5. Reelsmith Command Center (`web/`, served by `src/reelsmith/dashboard/server.ts`)
* React dashboard over the autopilot's Postgres data: overview, trends, content studio, draft reels (watch, edit caption, approve, schedule, publish, regenerate), published reels, calendar (IST), analytics, reports (CSV/JSON/print-to-PDF), autopilot controls, activity log and settings.
* Served by the Cloud Run bot at `/` (built into the Docker image). Locally: `npm run build && npm run web:build && npm run dashboard`, or `npm run web:dev` against `npm run dashboard` for hot reload.
* Sign-in: set `ADMIN_PASSWORD_HASH` from `npm run dashboard:hash-password -- '<password>'`. Draft videos stream from a private bucket (`VIDEO_BUCKET`) through the signed-in API; a public copy is made only when a reel is published.

### 6. Autopilot (`src/reelsmith/autopilot/`, `src/reelsmith/trends/`, `src/reelsmith/learning/`)
Discovers trends, picks opportunities, produces original reels and publishes them without Telegram input. State lives in PostgreSQL, so restarts and redeploys lose nothing.

| Stage | When | What |
| :--- | :--- | :--- |
| Discovery | every `TREND_DISCOVERY_INTERVAL_MINUTES` (10) | Instagram Graph API hashtag search (`top_media` + `recent_media`) and Business Discovery of `REFERENCE_ACCOUNTS_*`, plus YouTube Data API, Hacker News, Google Trends (IN) and Reddit (OAuth). Each source is paced to its own quota. Reels found in the last 24h are re-polled to measure growth. |
| Analysis | every `TREND_ANALYSIS_INTERVAL_MINUTES` (60) | Free pre-score (velocity, engagement, freshness, niche keywords) → Gemini multimodal analysis of the best `MAX_TRENDS_PER_ANALYSIS_CYCLE` (video attached when Meta returns `media_url`, YouTube by URL, else labelled metadata-only) → weighted 0-100 score with a confidence value → strategist turns qualified trends into original concepts and production jobs. |
| Production | queue worker | `TrendSynthesizer.produceClone` (same Veo + Remotion pipeline as `/clone`) → `AnimationQualityGate` → asset hosted → approval (channels in `AUTOPILOT_APPROVAL_CHANNELS`) or publish queue. |
| Publishing | queue worker | One at a time across instances. Dry run records a simulation. Live mode enforces daily limits, minimum interval, duplicate-headline check and Meta's publishing quota; Instagram, Facebook and YouTube are recorded per platform so a retry never double-posts. |
| Learning | every 6h + daily report at `AUTOPILOT_DAILY_REPORT_HOUR` | Instagram insights for our posts → what styles, hooks, durations and hours work → fed into the next strategist prompts. Never edits code. |

Run it inside the bot (`AUTOPILOT_ENABLED=true`, Cloud Run needs CPU always allocated and min instances 1), or standalone with `npm run autopilot` / `npm run autopilot:once`. Cloud Scheduler can also `POST /api/autopilot/tick` with the bearer token.

Telegram: `/autopilot_status` `/autopilot_report` `/trends` `/top_trends` `/production_queue` `/published_today` `/autopilot_pause` `/autopilot_resume` `/autopilot_dry_run` `/autopilot_live` `/approve <id>` `/reject <id>`.

HTTP (all need `Authorization: Bearer $AUTOPILOT_API_TOKEN`): `GET /api/autopilot/status`, `/api/trends`, `/api/trends/:id`, `/api/content/ideas`, `/api/production/jobs`, `/api/published`, `/api/analytics`; `POST /api/autopilot/pause|resume|mode|tick`, `/api/production/jobs/:id/approve|reject`.

Tests: `npm test` runs the pure autopilot tests; set `TREND_DATABASE_URL` to a throwaway database to also run the queue, dedupe, lease and publishing tests (they drop the autopilot tables).

---

## 📝 Automated Markdown Documentation Logs

Every autonomous run maintains transparent, human-readable Markdown logs:

* [`reports/REELSMITH_STRATEGIC_BLUEPRINT.md`](./reports/REELSMITH_STRATEGIC_BLUEPRINT.md): Master architecture covering audio-video precision standards, multi-platform market research (Google Trends, Reddit, Instagram), and long-term enterprise reliability.
* [`reports/LATEST_STORY_RUN.md`](./reports/LATEST_STORY_RUN.md): Full narration, 4 scene breakdowns, moral, and live Instagram/CDN links for `@kahanikiduniya58`.
* [`reports/LATEST_TECH_RUN.md`](./reports/LATEST_TECH_RUN.md): Tech news headline, visual plan, audio script, and live links for `@officeseghartak97`.
* [`reports/reelsmith_latest_report.md`](./reports/reelsmith_latest_report.md): Latest executive audit of both channels, engagement rates, and scouted viral opportunities.
* [`reports/REELSMITH_IMPROVEMENTS.md`](./reports/REELSMITH_IMPROVEMENTS.md): Chronological changelog of autonomous AI commits made to the repository.

---

## 🛠️ CLI Quickstart

```bash
# 1. Install dependencies
npm install

# 2. Build TypeScript
npm run build

# 3. Run the automated 15-test verification suite
npm test

# 4. Run Tech News Agent (@officeseghartak97)
npm run start

# 5. Run Hindi Story Agent (@kahanikiduniya58)
npm run start:story

# 6. Run Reelsmith Strategy Cycle
npm run reelsmith

# 7. Launch Reelsmith Interactive Web Dashboard (http://localhost:3000)
npm run reelsmith:dashboard

# 8. Run Autonomous GitHub AI Improver
npm run reelsmith:improve

# 9. Run Autonomous Workflow Healer (Auto-detects failed runs, diagnoses, fixes & reruns)
npm run agent:heal

# 10. Run any agent directly with auto-healing retry
npm run agent:heal-run -- story
```

---

## ⚙️ GitHub Actions Scheduled Workflows

| Workflow | File | Frequency | Purpose |
| :--- | :--- | :--- | :--- |
| **Story Agent** | `.github/workflows/story-agent.yml` | Hourly (`cron: 0 * * * *`) | Publishes illustrated Hindi story reels with Part 1/2 cliffhangers |
| **Tech Agent** | `.github/workflows/insta-news-agent.yml` | Daily (`cron: 0 8 * * *`) | Publishes tech news reels / meme cards |
| **Reelsmith Orchestrator** | `.github/workflows/reelsmith-orchestrator.yml` | Every 6 hours | Scans trends, audits channel performance, updates learning base |
| **AI Repo Improver** | `.github/workflows/reelsmith-improver.yml` | Hourly (`cron: 0 * * * *`) | Analyzes repository with Gemini, tests improvements, pushes to `master` |
| **Workflow Healer** | `.github/workflows/workflow-healer.yml` | On failure & every 30m | Auto-reads failure logs via Gemini AI, writes & commits code fix, and reruns failed runs |

---

## 🔐 Environment Variables

| Variable | Description |
| :--- | :--- |
| `GEMINI_API_KEY` | Google AI Studio Gemini API key |
| `IG_ACCESS_TOKEN` | Meta Graph API User/Page Access Token for Tech account |
| `IG_USER_ID` | Instagram Business Account ID for `@officeseghartak97` |
| `FB_PAGE_ID` | Facebook Page ID for Tech cross-posting |
| `KAHANI_ACCESS_TOKEN` | Meta Graph API Access Token for Hindi Stories account |
| `KAHANI_IG_USER_ID` | Instagram Business Account ID for `@kahanikiduniya58` |
| `KAHANI_FB_PAGE_ID` | Facebook Page ID for Kahani Ki Duniya cross-posting |
| `GH_TOKEN` / `GITHUB_TOKEN` | GitHub Personal Access Token or Actions Token |
| `REPLICATE_API_TOKEN` | *(Recommended)* Replicate API token for AI Video Generation (Wan 2.1 / Minimax / Kling AI) |
| `LUMA_API_KEY` | *(Optional)* Luma Dream Machine Ray API Key for AI Video Generation |
| `KLING_ACCESS_KEY` & `KLING_SECRET_KEY` | *(Optional)* Kling AI API credentials for character video generation |
| `AUTOPILOT_ENABLED` / `AUTOPILOT_DRY_RUN` | Autopilot on/off (default off) and dry run (default true; Telegram `/autopilot_live` overrides at runtime) |
| `TREND_DATABASE_URL` | PostgreSQL connection string (required when the autopilot is enabled). `TREND_QUEUE_PROVIDER` only supports `postgres` |
| `AUTOPILOT_API_TOKEN` | Bearer token for `/api/*`; the API is off without it |
| `YOUTUBE_API_KEY` | *(Optional)* YouTube Data API v3 key for YouTube discovery |
| `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` | *(Optional)* Reddit script-app credentials for Reddit discovery |
| `REFERENCE_ACCOUNTS_TECH` / `REFERENCE_ACCOUNTS_STORY` | *(Optional)* Comma-separated Business/Creator usernames to monitor |
| `TREND_HASHTAGS_TECH` / `TREND_HASHTAGS_STORY` | *(Optional)* Hashtags to search (Meta allows 30 unique per account per week) |
| `TREND_DISCOVERY_INTERVAL_MINUTES` (10), `TREND_ANALYSIS_INTERVAL_MINUTES` (60), `PERFORMANCE_COLLECTION_INTERVAL_MINUTES` (360), `AUTOPILOT_DAILY_REPORT_HOUR` (8), `AUTOPILOT_TIMEZONE` (Asia/Kolkata) | Schedule |
| `MAX_DISCOVERY_RESULTS_PER_CYCLE` (50), `MAX_TRENDS_PER_ANALYSIS_CYCLE` (20), `TREND_MINIMUM_SCORE` (75), `TREND_MINIMUM_CONFIDENCE` (50), `TREND_SCORE_WEIGHTS` (`velocity=25,engagement=20,relevance=25,quality=15,feasibility=10,freshness=5`) | Selection |
| `MAX_DAILY_POSTS_TECH` / `_STORY` (2), `MIN_POST_INTERVAL_MINUTES` (180), `AUTOPILOT_APPROVAL_CHANNELS` | Publishing limits; approval list takes `TECH_MEME_CHANNEL`, `STORY_CHANNEL` |
| `MAX_DAILY_PRODUCTIONS_TECH` / `_STORY` (3), `DAILY_BUDGET_USD_TECH` / `_STORY` (10), `MONTHLY_BUDGET_USD` (0 = none), `COST_PER_VIDEO_USD` (3), `COST_PER_ANALYSIS_USD` (0.01), `MAX_VIDEO_GENERATION_ATTEMPTS` (2), `MAX_CONCURRENT_PRODUCTIONS` (1) | Cost controls; production is deferred to the next day once a budget is spent. Most of these can also be changed in Command Center → Settings |
| `ADMIN_PASSWORD_HASH`, `ADMIN_USERNAME` (admin), `SESSION_SECRET` *(optional)* | Command Center sign-in |
| `VIDEO_BUCKET` | Private Google Cloud Storage bucket for draft videos (the Cloud Run service account needs object read/write). Without it drafts live on local disk and are lost on redeploy |
