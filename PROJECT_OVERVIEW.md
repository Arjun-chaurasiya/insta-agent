# 🌟 Insta-Agent & Reelsmith Studio: Complete System Architecture & Project Guide

> **A fully autonomous, multi-channel AI media production studio, content flywheel, and self-improving DevOps engine powered by Google Gemini, Google Cloud Vertex AI, Remotion, and Meta Graph API.**

---

## 📑 Table of Contents
1. [Executive Summary & Core Vision](#1-executive-summary--core-vision)
2. [Automated Channel Portfolio](#2-automated-channel-portfolio)
3. [System Architecture Diagram](#3-system-architecture-diagram)
4. [Autonomous Pipelines & Engines](#4-autonomous-pipelines--engines)
   - [A. Reelsmith Telegram Studio Bot (Cloud Run 24/7)](#a-reelsmith-telegram-studio-bot-cloud-run-247)
   - [B. Reverse-Engineering & Reel Deconstructor](#b-reverse-engineering--reel-deconstructor)
   - [C. AI Video Generation Pipeline (Google Veo & Remotion)](#c-ai-video-generation-pipeline-google-veo--remotion)
   - [D. Hindi Story Production Pipeline (@kahanikiduniya58)](#d-hindi-story-production-pipeline-kahanikiduniya58)
   - [E. Multi-Platform Syndication (Instagram, Facebook & YouTube)](#e-multi-platform-syndication-instagram-facebook--youtube)
   - [F. Autonomous DevOps: Self-Improver & Workflow Healer](#f-autonomous-devops-self-improver--workflow-healer)
5. [Codebase Organization & Directory Structure](#5-codebase-organization--directory-structure)
6. [CLI Scripts & Automation Commands](#6-cli-scripts--automation-commands)
7. [Environment Variables & Credentials Manifest](#7-environment-variables--credentials-manifest)
8. [Deployment & Infrastructure](#8-deployment--infrastructure)

---

## 1. Executive Summary & Core Vision

`insta-agent` is an enterprise-grade autonomous media ecosystem. It operates 24/7 without requiring manual video editing, graphic design, or post-production. It continuously monitors trends, reverse-engineers viral social media patterns, crafts high-retention video assets, and syndicates them across Instagram Reels, Facebook Pages, and YouTube Shorts.

### Core Architectural Mandates:
* **Zero-Cliffhanger Hindi Storytelling:** Stories for `@kahanikiduniya58` strictly follow a complete 4-scene narrative arc (Beginning ➔ Conflict ➔ Climax ➔ Resolution & Moral). Stories never end on cliffhangers or deferred episodes.
* **100% Native AI Video Pipeline:** No programmatic canvas shape-drawing; all scenes use cinematic 3D generative video (Google Veo 3.1 Lite, Replicate, Fal.ai, Luma Ray) directed by keyframe anchor images.
* **Broadcast Audio & Kinetic Typography:** Multimodal subtitle alignment via Remotion and Whisper, with voiceovers upmixed to 44.1 kHz stereo AAC with a +6.8dB mobile speaker volume boost.
* **Autonomous Self-Healing & Evolution:** Automated workflows run hourly to self-audit, repair broken GitHub actions, and push tested enhancements to the codebase.

---

## 2. Automated Channel Portfolio

| Channel | Handle | Primary Niche | Schedule | Production Pipeline |
| :--- | :--- | :--- | :--- | :--- |
| **Tech & Memes** | [`@officeseghartak97`](https://www.instagram.com/officeseghartak97/) | AI Breakthroughs, Tech News, Developer Relatable Commute Humor | Daily at 08:00 UTC & On-Demand | Multi-Scene 9:16 Reel / 4:5 Visual Meme Card |
| **Hindi Sacred Stories** | [`@kahanikiduniya58`](https://www.instagram.com/kahanikiduniya58/) | Sacred Ramayana Kandas & StoryWeaver Moral Tales | Hourly & On-Demand | 4-Scene 3D Animation + 54px Kinetic Subtitles + Authentic Moral |

---

## 3. System Architecture Diagram

```
                        ┌────────────────────────────────────────────────────────┐
                        │             INCOMING SOURCES & INGESTION               │
                        │  • Telegram Bot (Android Share Sheet ➔ Cloud Run 24/7) │
                        │  • Cron Schedules (GitHub Actions Workflows)           │
                        │  • Trend Scouts (Hacker News, Reddit, Public Web)      │
                        └──────────────────────────┬─────────────────────────────┘
                                                   │
                                                   ▼
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│                                 REELSMITH AUTONOMOUS BRAIN                                       │
│                                                                                               │
│   ┌───────────────────────────┐   ┌───────────────────────────┐   ┌───────────────────────┐   │
│   │    Reel Deconstructor     │   │     Hook Matrix Engine    │   │  Whisper Audio Aligner│   │
│   │ Gemini Multimodal + OG    │──▶│ 3 Variations (Curiosity,  │──▶│ Precise Word-Level    │   │
│   │ Scraper (Twitterbot UA)   │   │ Shock, Relatable POV)     │   │ Timestamping          │   │
│   └───────────────────────────┘   └───────────────────────────┘   └───────────────────────┘   │
│                                                   │                                           │
│                                                   ▼                                           │
│   ┌───────────────────────────────────────────────────────────────────────────────────────┐   │
│   │                      Two-Stage Keyframe-First Video Synthesis                         │   │
│   │   1. Anchor Keyframes: FLUX.1 / Imagen 3 generates character-consistent frame         │   │
│   │   2. Image-to-Video: Google Veo 3.1 Lite (Vertex AI) / Wan2.1 / Kling / Luma Ray      │   │
│   └───────────────────────────────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                               │
                                               ▼
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│                              REMOTION RENDERING & AUDIO PIPELINE                              │
│   • Remotion 4.0 Studio (@remotion/renderer + Chromium headless)                              │
│   • Kinetic Subtitles with dynamic pop-in & highlight keywords (#FFCC00 / #00FFFF)            │
│   • Edge TTS (Hindi Neural: hi-IN-SwaraNeural / MadhurNeural; English: en-US-Christopher)    │
│   • Animation Quality Gate: Audio sync, 1080x1920 9:16 stream validation, duration checks     │
└──────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                               │
                                               ▼
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  MULTI-PLATFORM SYNDICATION                                   │
│                                                                                               │
│   ┌───────────────────────────┐   ┌───────────────────────────┐   ┌───────────────────────┐   │
│   │   GitHub Releases CDN     │   │     Meta Graph API v22.0  │   │  Facebook Page API    │   │
│   │ Direct CDN Video Hosting  │──▶│ Instagram Reel Container  │──▶│ Automatic Cross-Post  │   │
│   │ for Meta API Ingestion    │   │ Creation & Polling Worker │   │ (Permanent Token)     │   │
│   └───────────────────────────┘   └───────────────────────────┘   └───────────────────────┘   │
│                                                   │                                           │
│                                                   ▼                                           │
│   ┌───────────────────────────────────────────────────────────────────────────────────────┐   │
│   │                      Reports, Revenue Tracking & Monetization                         │   │
│   │   • Live Telegram Status Notification to Admin                                        │   │
│   │   • REVENUE_DASHBOARD.md & REELSMITH_STRATEGIC_BLUEPRINT.md updated                      │   │
│   └───────────────────────────────────────────────────────────────────────────────────────┘   │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Autonomous Pipelines & Engines

### A. Reelsmith Telegram Studio Bot (Cloud Run 24/7)
* **File:** `src/reelsmith/bot/telegram-bot.ts`
* **Deployment:** Hosted on Google Cloud Run (`viralx-bot` in `us-central1`).
* **Zero-Typing Mobile Workflow:**
  1. User scrolls Instagram on mobile.
  2. Taps **Share ➔ Telegram ➔ Reelsmith Studio Bot**.
  3. The bot queues the Reel in an in-memory asynchronous FIFO queue.
  4. Bot auto-deconstructs the Reel, selects the target channel, generates 3D scenes via Veo/Remotion, and publishes live.
* **Mobile AI Engineer (`/code` command):**
  - Allows code manipulation directly from Telegram (`/code [@repo] <instructions>`).
  - Implements changes via Gemini, compiles with `npm run build`, runs tests, and pushes to `master` (auto-deploying the bot) or opens a GitHub pull request.

### B. Reverse-Engineering & Reel Deconstructor
* **File:** `src/reelsmith/research/reel-deconstructor.ts`
* **Features:**
  - Ingests raw Instagram Reel URLs.
  - Downloads MP4 using `yt-dlp` with multiple user-agent configurations.
  - **Datacenter Anti-Block Fallback:** When deployed on Cloud Run, Instagram blocks direct video downloading; the engine seamlessly falls back to scraping OpenGraph metadata using the `Twitterbot/1.0` User-Agent.
  - Accurately parses Unicode/Hindi captions, extracts poster images, and queries Gemini Multimodal models (`gemini-3.5-flash-lite`, `gemini-3.8-flash`) to decode hook retention mechanics and pacing.

### C. AI Video Generation Pipeline (Google Veo & Remotion)
* **Video Providers:** `src/story/ai-video-provider.ts`
  - **Google Veo 3.1 Lite (`veo-3.1-lite-generate-001` on Vertex AI)** — Primary default provider.
  - **Replicate:** Wan 2.1 (`wan-video/wan-2.1-t2v-14b`), MiniMax (`minimax/video-01`), Kling.
  - **Fal.ai & Luma Ray:** High-speed fallbacks.
* **Keyframe-First Two-Stage Generation:**
  - `src/story/keyframe-designer.ts` generates anchor keyframes using FLUX.1 / Imagen 3.
  - Keyframes are animated through Image-to-Video (I2V) to ensure character consistency across scene transitions.
* **Remotion Composition Engine:**
  - Located in `src/remotion/`.
  - Stitches video scenes, overlays kinetic word-by-word subtitles (`KineticSubtitles.tsx`), renders smooth progress bars (`ProgressBar.tsx`), and exports broadcast-ready 1080x1920 60fps MP4s.

### D. Hindi Story Production Pipeline (@kahanikiduniya58)
* **File:** `src/story-agent.ts`
* **Sources:**
  - **Ramayana Kandas (`stories/*-kanda/`):** Bala Kanda, Ayodhya Kanda, Aranya Kanda, Kishkindha Kanda, Sundara Kanda, Yuddha Kanda, and Uttara Kanda.
  - **StoryWeaver (CC-BY 4.0):** Rich Indian moral folktales.
* **Quality Mandates:**
  - 100% pure Hindi dialogue and narration (no English or Hinglish).
  - Four distinct narrative beats: Beginning ➔ Dialogue & Conflict ➔ Clever Resolution ➔ Heartwarming Payoff with clear moral lesson (*सीख*).
  - Validated by `AnimationQualityGate` before upload.

### E. Multi-Platform Syndication
* **File:** `src/reelsmith/syndication/custom-video-publisher.ts`
* **Asset Hosting:** Videos are hosted on GitHub Releases CDN (`GitHubAssetHost`), providing high-bandwidth direct download URLs that Meta's servers can ingest without rate limits.
* **Instagram Reels:** Publishes via Meta Graph API v22.0 Reel containers, polling until processing finishes.
* **Facebook Pages:** Automatically cross-posts videos to the linked Facebook Page (`1412124595323481`).
* **YouTube Shorts:** Integrated for future AdSense syndication via OAuth2 refresh tokens.

### F. Autonomous DevOps: Self-Improver & Workflow Healer
* **Workflow Healer (`src/reelsmith/devops/workflow-healer.ts`):**
  - Monitors GitHub Action run statuses via GitHub REST API.
  - Automatically identifies failed workflows, diagnoses root cause errors with Gemini, patches the failure, and re-triggers the run.
* **Autonomous Repo Improver (`src/reelsmith/devops/repo-improver.ts`):**
  - Scheduled hourly (`.github/workflows/reelsmith-improver.yml`).
  - Evaluates codebase architecture, improves viral hook logic, runs automated unit tests, and commits verified improvements to `master`.

---

## 5. Codebase Organization & Directory Structure

```
insta-agent/
├── .github/
│   ├── healer_state.json                 # State store for autonomous healer runs
│   └── workflows/
│       ├── deploy-bot.yml                # CI/CD: Deploys viralx-bot to Cloud Run
│       ├── insta-news-agent.yml          # Cron: Daily tech meme/reel generation
│       ├── story-agent.yml               # Cron: Hourly Hindi story reel generation
│       ├── storyweaver-agent.yml         # Cron: StoryWeaver pipeline
│       ├── viral-cloner.yml              # On-demand viral reel cloner
│       ├── reelsmith-improver.yml           # Cron: Hourly autonomous self-improvement loop
│       ├── reelsmith-orchestrator.yml       # Cron: Daily Reelsmith analytics & trend audit
│       └── workflow-healer.yml           # Cron: Continuous workflow failure healing
├── assets/
│   └── fonts/
│       └── NotoSansDevanagari.ttf        # Hindi font asset for canvas/subtitles
├── data/                                 # Runtime databases, cache, and downloads
├── reports/
│   ├── LATEST_CLONE_RUN.md               # Details of the most recent cloned reel
│   ├── LATEST_STORY_RUN.md               # Details of the latest Hindi story run
│   ├── LATEST_TECH_RUN.md                # Details of the latest Tech news run
│   ├── REVENUE_DASHBOARD.md              # Live monetization & multi-platform stats
│   ├── REELSMITH_IMPROVEMENTS.md            # Audit trail of AI self-commits
│   ├── REELSMITH_STRATEGIC_BLUEPRINT.md     # Strategy, guidelines, and benchmark docs
│   └── reelsmith_latest_report.md           # Executive summary of channel audits
├── stories/                              # Curated Ramayana Kandas & story catalogs
│   ├── bala-kanda/                       # 12 stories
│   ├── ayodhya-kanda/                    # 12 stories
│   ├── aranya-kanda/                     # 12 stories
│   ├── kishkindha-kanda/                 # 12 stories
│   ├── sundara-kanda/                    # 12 stories
│   ├── yuddha-kanda/                     # 12 stories
│   └── uttara-kanda/                     # 12 stories
├── src/
│   ├── index.ts                          # Tech news & meme agent entrypoint
│   ├── story-agent.ts                    # Hindi story agent entrypoint
│   ├── remotion/                         # Remotion video rendering pipeline
│   │   ├── index.ts                      # Remotion root entry
│   │   ├── renderer.ts                   # Headless rendering wrapper
│   │   ├── Root.tsx                      # Remotion composition registry
│   │   └── components/
│   │       ├── KineticSubtitles.tsx      # Synced dynamic text pop-ins
│   │       ├── ProgressBar.tsx           # Visual retention progress bar
│   │       └── ViralReelComposition.tsx  # Master 9:16 composition layout
│   ├── story/                            # Story generation submodules
│   │   ├── ai-video-provider.ts          # Video API client (Veo, Wan2.1, Fal, Luma)
│   │   ├── animation-quality-gate.ts     # Video/audio quality gate validator
│   │   ├── character-bible.ts            # Visual consistency bible for characters
│   │   ├── keyframe-designer.ts          # FLUX / Imagen 3 anchor keyframe engine
│   │   ├── speech-aligner.ts             # Audio timestamping engine
│   │   ├── story-analyzer.ts             # Script analysis and scene decomposition
│   │   ├── video-composer.ts             # FFmpeg fallbacks and video stitching
│   │   └── whisper-aligner.ts            # Whisper.cpp integration
│   └── reelsmith/                           # Reelsmith Content & DevOps Brain
│       ├── config.ts                     # Environment & runtime configuration
│       ├── orchestrator.ts               # Master orchestrator coordinator
│       ├── types.ts                      # Shared TypeScript data models
│       ├── analyzer/                     # Meta Graph API analytics & hook evaluation
│       ├── bot/                          # Telegram Bot & Mobile AI Engineer
│       ├── cli/                          # CLI commands (clone-runner.ts)
│       ├── dashboard/                    # Real-time web dashboard (Express)
│       ├── devops/                       # repo-improver.ts & workflow-healer.ts
│       ├── engine/                       # Video studio, synthesizer, and draft queue
│       ├── growth/                       # Monetization and Telegram reporting
│       ├── research/                     # Trend scout, fact checker, reel deconstructor
│       └── syndication/                  # Custom video publisher & CDN hosting
├── tests/
│   └── reelsmith.test.ts                    # Complete 15-test verification suite
├── cloudbuild.yaml                       # Cloud Build container image configuration
├── Dockerfile                            # Production container image with Remotion/FFmpeg
├── package.json                          # NPM dependencies and script definitions
└── tsconfig.json                         # Strict TypeScript configuration
```

---

## 6. CLI Scripts & Automation Commands

```bash
# Build TypeScript
npm run build

# Run Verification Test Suite (15 comprehensive unit & integration tests)
npm test

# Launch Tech Channel Agent (@officeseghartak97)
npm run start             # Auto-detects format (Reel or Meme)
npm run start:meme        # Force 4:5 visual meme card
npm run start:video       # Force 9:16 multi-scene AI video

# Launch Hindi Story Agent (@kahanikiduniya58)
npm run start:story                 # Auto-selects next unposted story
npm run start:story:ramayana        # Force Ramayana Kanda mode
npm run start:story:storyweaver     # Force StoryWeaver folktale mode

# Run Reelsmith Operations
npm run reelsmith            # Run single strategic audit cycle
npm run reelsmith:dashboard  # Start interactive web dashboard (http://localhost:3000)
npm run reelsmith:clone      # CLI Interactive Reel Deconstructor & Cloner
npm run reelsmith:improve    # Run autonomous self-improver loop manually

# DevOps & Healing
npm run agent:heal        # Audit and heal broken GitHub Actions workflows
npm run start:bot         # Run Telegram Bot locally (long-polling mode)
```

---

## 7. Environment Variables & Credentials Manifest

To run the full suite locally or in CI/CD, configure the following secrets in your `.env` or GitHub Repository Secrets:

| Variable Name | Purpose | Required For |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Multimodal analysis, script generation, and code evaluation | Core |
| `INSTAGRAM_ACCESS_TOKEN` | Meta Graph API v22.0 token for `@officeseghartak97` | Tech Posting |
| `INSTAGRAM_ACCOUNT_ID` | Instagram Business Account ID for Tech Channel | Tech Posting |
| `STORY_INSTAGRAM_ACCESS_TOKEN` | Meta Graph API v22.0 token for `@kahanikiduniya58` | Story Posting |
| `STORY_INSTAGRAM_ACCOUNT_ID` | Instagram Business Account ID for Story Channel | Story Posting |
| `FACEBOOK_PAGE_ACCESS_TOKEN` | Permanent Page Token for cross-posting to Facebook | FB Syndication |
| `FACEBOOK_PAGE_ID` | Facebook Page ID (e.g. `1412124595323481`) | FB Syndication |
| `TELEGRAM_BOT_TOKEN` | Bot API token from `@BotFather` | Telegram Bot |
| `TELEGRAM_CHAT_ID` | Admin Chat ID for notifications & authorization | Telegram Bot |
| `GCP_PROJECT_ID` | Google Cloud Project ID for Vertex AI (Veo) and Cloud Run | AI Video & Cloud Run |
| `GCP_SA_KEY` | Service Account JSON credentials for Vertex AI & Cloud Build | Deployment & Video |
| `REPLICATE_API_TOKEN` | (Optional) Fallback AI video generation (Wan2.1 / Kling) | Fallback Video |
| `FAL_KEY` | (Optional) Fal.ai high-speed AI video generation | Fallback Video |
| `GH_TOKEN` / `GITHUB_TOKEN` | GitHub Releases CDN hosting & workflow self-healing | DevOps & CDN |

---

## 8. Deployment & Infrastructure

### Cloud Run Service (`viralx-bot`)
* **Environment:** Fully containerized on Ubuntu 22.04 with Node.js 20, FFmpeg, FFprobe, and Chromium headless dependencies for Remotion.
* **Region:** `us-central1`.
* **Scaling:** Minimum 1 instance (always-on) to maintain real-time Telegram polling and asynchronous video rendering.
* **Memory & CPU:** Configured with 4GiB memory and 2 vCPUs to support headless Remotion video rendering.
* **CI/CD Pipeline (`.github/workflows/deploy-bot.yml`):**
  - Triggers on every push to `master`.
  - Runs `npm test` as a quality gate.
  - Submits Docker build to Google Cloud Build with layer caching.
  - Deploys new revision to Google Cloud Run automatically.

---

*Authored autonomously by Reelsmith Autonomous AI Engineer & Media Architecture Team.*
