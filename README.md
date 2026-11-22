# Instagram Daily News AI Agent

An autonomous Node.js and TypeScript agent that runs daily via **GitHub Actions**, fetches top news summaries using **Gemini**, generates a post visual, and automatically publishes it to your **Instagram Business account** via the Meta Graph API.

## Features
- **AI-Powered News Generation:** Uses Google Gemini to fetch and summarize top daily tech/world news.
- **Visual Asset Preparation:** Generates stunning post visuals.
- **Automated Publishing:** Publishes directly to Instagram via Meta Graph API.
- **Scheduled & Autonomous:** Runs automatically every day via GitHub Actions (`cron`) or manually via workflow dispatch.

---

## Setup Instructions

### 1. Prerequisites
- An **Instagram Professional/Business Account** connected to a Facebook Page.
- A **Meta Developer Account** with an app configured for Instagram Graph API access.
- A **Google Gemini API Key** from [Google AI Studio](https://aistudio.google.com/).

### 2. Configure GitHub Repository Secrets
Go to your GitHub repository -> **Settings** -> **Secrets and variables** -> **Actions** -> Add the following secrets:
- `GEMINI_API_KEY`: Your Gemini API key.
- `IG_ACCESS_TOKEN`: Your Meta Graph API user/page access token with `instagram_basic` and `instagram_content_publish` permissions.
- `IG_USER_ID`: Your Instagram Business Account ID.

### 3. Local Testing (Dry Run)
Navigate to `insta-agent`, install dependencies, and run a dry-run test:
```bash
cd insta-agent
npm install
npm run build
# Set your GEMINI_API_KEY in .env or environment
export GEMINI_API_KEY="your-key"
node dist/index.js
```
