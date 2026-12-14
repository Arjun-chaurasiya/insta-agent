# Implementation Plan: MysteryVerse Hindi Channel

## 1. Type Additions
- `src/reelsmith/types.ts`: Add `MYSTERY_CHANNEL` to `ChannelType`.
- `src/reelsmith/config.ts`: Add `mystery` account config with environment variables (e.g., `MYSTERY_IG_USER_ID`, `MYSTERY_IG_ACCESS_TOKEN`, `MYSTERY_VOICE_NAME` defaulting to `hi-IN-MadhurNeural`).

## 2. Autopilot Settings
- `src/reelsmith/autopilot/config.ts`: Add `MYSTERY_CHANNEL` to `CHANNELS` array. Provide default settings for daily caps, reference accounts, and hashtags for `MYSTERY_CHANNEL`.

## 3. Telegram Bot Control & Detection
- `src/reelsmith/bot/telegram-bot.ts`: Update `autoDetectChannel` with regex for space/science/history/mystery keywords to map to `MYSTERY_CHANNEL`.
- Add telegram slash commands: `/mystery_status`, `/mystery_next`, `/mystery_generate`, `/mystery_publish`, etc.

## 4. Trend Discovery & Content Research
- `src/reelsmith/trends/trend-sources/public-sources.ts`: Add `NICHE_QUERIES` and `NICHE_KEYWORDS` for `MYSTERY_CHANNEL`.
- Ensure HackerNews and Reddit sources are configurable to discover relevant subreddits/topics (e.g., `space`, `history`, `UnsolvedMysteries`, `psychology`).
- `src/reelsmith/trends/content-strategist.ts`: Add formatting and prompting instructions to generate scripts based on the 8-point requirement (hook, context, facts, suspense, explanation, conclusion, CTA) in conversational Hindi.

## 5. Script & Prompt Generation
- `src/story/ai-video-provider.ts`: Add a visual style for MysteryVerse (e.g., "Cinematic documentary, realistic 3D, dramatic moody lighting, scientific illustration").
- Modify `buildStoryPlanPrompt` to enforce the 45-60 second duration and the exact scene structuring required by the blueprint. Ensure G-rated constraint is shared.

## 6. Infrastructure & Deployment
- The GitHub Actions scheduling can be added later by the user (as a YAML file similar to `story-agent.yml`), but the core code needs to support `npm run start:mystery` or similar entry point.
- Ensure audio generation uses the expressive TTS setup we just hardened.
- Ensure existing databases/tables accommodate the new channel without migration changes (PostgreSQL `VARCHAR` can naturally handle the new enum string).
