# Video Quality Improvement Plan

Scope: the AI video path for story and mystery reels. Based on reading `src/story/ai-video-provider.ts`, `src/reelsmith/mystery/mystery-producer.ts`, `src/story/animation-quality-gate.ts`, `src/remotion/components/ViralReelComposition.tsx`, and `src/story/footage.ts`. Not yet verified by rendering a new sample (credits are exhausted).

## Why the output looks static

Ranked by likely impact.

1. **Still images are being shown as video (mystery reels).** `mystery-producer.ts` (around lines 252–277) catches any video-generation error and substitutes a `zoompan` push-in on a single keyframe. That is a moving still image, not generated footage. This is the main reason the reels look like slideshows, and it hides provider failures. `AGENTS.md` forbids this.
2. **Video failures are silent in the story path.** `ai-video-provider.ts` falls back between providers and the story agent logs a note, so a failed scene can ship without anyone noticing. The quality gate then passes it.
3. **The quality gate measures pixel change, not motion or content.** `animation-quality-gate.ts` passes a reel when the frame-to-frame difference exceeds 2.5%. Compression noise, subtitles and a slow zoom all clear that bar. The 12/11 story report shows "Motion Score 98.8%" and "PASSED" for a reel the user says looks static. The gate needed a real motion check, not a diff threshold.
4. **Scenes are looped when the clip is short.** `ViralReelComposition.tsx` wraps each clip in `<Loop>`, and `fitFootageToDuration` loops as a last resort. A 5s clip shown for 8s repeats its motion, which reads as fake.
5. **Prompts ask for generic motion.** `buildCinematicScenePrompt` adds one camera move per scene plus "eye blinks, subtle breathing". It does not describe the concrete action from the scene plan, so the model has little to animate. Mystery scenes also use no characters (`characters: []`), so the only motion is camera drift.
6. **Anchor keyframe is generated with an image model first.** The keyframe then constrains the video. If the keyframe is static or poorly composed, the video inherits that. This is also where a Veo/Omni-vs-image model mismatch would show.
7. **"Interactive" is mostly subtitles and a progress bar.** The kinetic subtitles are the only on-screen motion beyond the footage. Nothing draws the eye to the action (no cut rhythm, no sound design).

## Model note

The default video model is now `gemini-omni-1.2-flash`. Its Gemini API entry only lists `generateContent`, and I have not seen it return a video clip. Before judging quality, confirm the first real scene returns a video file. If it doesn't, the per-scene error should stop the run, not fall back to a still.

## Plan

### Phase 1: Stop fake video (small, do first)
- Remove the `zoompan` fallback in `mystery-producer.ts`. A failed scene should fail the run and write the error to the run report. This matches the rule in `AGENTS.md`.
- Keep the story path's `fitFootageToDuration` loop only as a logged warning, and count loop time in the report.
- Make the quality gate fail any reel with a looped or still segment.

### Phase 2: Real motion checks
- Replace the 2.5% pixel-diff rule with per-scene checks: optical-flow or motion-vector magnitude per scene, and a check that the moving region is the subject, not the background.
- Compare measured motion with the scene's intended motion level from the plan. A deliberate still shot should be marked as such, not passed by accident.
- Report failures by scene and timestamp.

### Phase 3: Better scene prompts
- Build prompts from the scene's `primaryPhysicalAction` with a start → middle → end description, not generic "blinks and breathing".
- For mystery reels, describe the on-screen subject and its movement (e.g. "a satellite rotates slowly; dust crosses the lens"), not only camera drift.
- Pass the keyframe and clip length into the prompt so duration matches the narration.

### Phase 4: Semantic check on the output
- Sample 3–4 frames per scene and ask Gemini whether they match the scene's intended action. Store the answer and confidence in the report. Block publication on a clear mismatch.

### Phase 5: Verify with one real sample
- After credits are restored, generate one 30-second reel with publish off.
- Check: every scene is a real clip (provider job ID in the log), motion report passes, semantic check passes, and a contact sheet of frames is saved for review.
- Only then turn publish on.

## Not in scope for this plan
- Changing the voice/narration (covered by the open branch `feat/expressive-hindi-narration`).
- Changing the publishing integrations.

## Blockers
- Usage credits: the org is out, so no new video can be generated to verify any of this.
- The 503 from Gemini research stopped the last mystery run before video generation.

## Open questions for you
- Are you OK with a reel failing outright (no publish) when a scene can't be generated, rather than posting a weaker version?
- Do you want the mystery channel to use characters on screen, or stay with documentary-style footage of objects and places?
