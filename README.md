# 🚀 Autonomous AI Media Studio & Growth Flywheel (`insta-agent`)

A fully autonomous, multi-channel AI content generation, video animation, and social media growth engine running on **GitHub Actions**, powered by **Google Gemini**, **FFmpeg**, **Canvas**, **Edge TTS**, and the **Meta Graph API (v22.0)**.

---

## 📺 Active Automated Channels

| Channel | Handle | Content Niche | Schedule | Pipeline Format |
| :--- | :--- | :--- | :--- | :--- |
| **Tech & Memes** | [`@officeseghartak97`](https://www.instagram.com/officeseghartak97/) | Daily Tech News, AI Hacks, Developer Relatable Memes | Daily at 08:00 UTC | Multi-Scene 9:16 Reel or 4:5 Meme Card |
| **Hindi Stories** | [`@kahanikiduniya58`](https://www.instagram.com/kahanikiduniya58/) | Illustrated Hindi Stories from StoryWeaver (CC-BY 4.0) | Hourly | 4-Scene Animated Narrative + 54px Bold Synced Text |

---

## ⚡ ViralX: AI Content Strategist & Growth Engine

ViralX operates as a senior digital content strategist, video producer, and DevOps agent:

```
                                  VIRALX ORCHESTRATOR
                              (npm run viralx / Dashboard)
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

### 1. Performance Analytics Engine (`src/viralx/analyzer/`)
* Fetches live metrics via Meta Graph API v22.0 (likes, comments, reach, impressions, engagement rates).
* AI Hook Evaluator (`hook-evaluator.ts`) scores opening lines (0-100) and predicts viewer retention.
* Historical logs saved to `data/viralx/performance_history.json`.

### 2. Trend Scout & Hook Matrix (`src/viralx/research/`)
* Scrapes real-time signals from Hacker News API, Reddit, and public tech feeds.
* Generates 3 competing psychological hook variations for every topic:
  * **Hook A (Curiosity):** Withholds crucial information to force watch time.
  * **Hook B (Shock / Contrarian):** Pattern interrupt challenging common assumptions.
  * **Hook C (Relatable POV):** Workplace & daily life empathy connection.
* Cross-checks claims with AI Fact-Checker (`fact-checker.ts`).

### 3. Video Studio & Pacing Engine (`src/viralx/engine/`)
* Renders 9:16 vertical video reels with Ken Burns camera zoom (`zoompan`), audio-synced text pop-in at 0.35s, and animated progress bars.
* Automatically upmixes voiceovers to **44.1 kHz stereo AAC** with `volume=2.2` boost (+6.8dB) for mobile speakers.
* Manages pre-generated draft reels in `data/viralx/drafts/`.

### 4. Autonomous GitHub Self-Improver (`src/viralx/devops/`)
* Runs an automated self-enhancement loop **every 1 hour** on GitHub Actions (`.github/workflows/viralx-improver.yml`).
* Evaluates the repository codebase with Gemini AI for viral retention hooks, performance, and code quality.
* Validates changes with `npm run build && npm test` (100% test passing required).
* Automatically commits and pushes verified improvements directly to `master` so the next scheduled run immediately uses the latest code.
* Logs all improvements to `reports/VIRALX_IMPROVEMENTS.md`.

### 5. Interactive Web Dashboard (`src/viralx/dashboard/`)
* Real-time dark-mode glassmorphic dashboard on port 3000.
* Live metrics, trend discovery, A/B hook matrix, studio queue, learning matrix, and 1-click action triggers.

---

## 📝 Automated Markdown Documentation Logs

Every autonomous run maintains transparent, human-readable Markdown logs:

* [`reports/VIRALX_STRATEGIC_BLUEPRINT.md`](./reports/VIRALX_STRATEGIC_BLUEPRINT.md): Master architecture covering audio-video precision standards, multi-platform market research (Google Trends, Reddit, Instagram), and long-term enterprise reliability.
* [`reports/LATEST_STORY_RUN.md`](./reports/LATEST_STORY_RUN.md): Full narration, 4 scene breakdowns, moral, and live Instagram/CDN links for `@kahanikiduniya58`.
* [`reports/LATEST_TECH_RUN.md`](./reports/LATEST_TECH_RUN.md): Tech news headline, visual plan, audio script, and live links for `@officeseghartak97`.
* [`reports/viralx_latest_report.md`](./reports/viralx_latest_report.md): Latest executive audit of both channels, engagement rates, and scouted viral opportunities.
* [`reports/VIRALX_IMPROVEMENTS.md`](./reports/VIRALX_IMPROVEMENTS.md): Chronological changelog of autonomous AI commits made to the repository.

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

# 6. Run ViralX Strategy Cycle
npm run viralx

# 7. Launch ViralX Interactive Web Dashboard (http://localhost:3000)
npm run viralx:dashboard

# 8. Run Autonomous GitHub AI Improver
npm run viralx:improve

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
| **ViralX Orchestrator** | `.github/workflows/viralx-orchestrator.yml` | Every 6 hours | Scans trends, audits channel performance, updates learning base |
| **AI Repo Improver** | `.github/workflows/viralx-improver.yml` | Hourly (`cron: 0 * * * *`) | Analyzes repository with Gemini, tests improvements, pushes to `master` |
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
