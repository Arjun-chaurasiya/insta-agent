---
name: viralx-cinematic-video-overhaul
description: Audit, repair, and validate the ViralX AI video pipeline so it produces semantically aligned cinematic video rather than narration-led slideshows.
---

# ViralX Cinematic Video Engine Overhaul

## When to use

Use this skill when working in the `insta-agent` repository on story-to-video generation, AI video providers, scene planning, character continuity, audio/video synchronization, Remotion/FFmpeg composition, subtitles, visual QA, or publishing gates.

## Goal

Deliver a real, validated 30–60 second Hindi story video with moving AI-generated footage, narration-matched visuals, synchronized audio/subtitles, and a quality gate that blocks bad output.

## Required workflow

1. Inspect repository, working tree, scripts, tests, provider configuration, and deployment environment.
2. Trace one real execution from story input to final MP4.
3. Write `reports/CINEMATIC_VIDEO_ROOT_CAUSE.md` before broad code changes.
4. Design a minimal co-directed story/audio/visual pipeline.
5. Implement scene planning with observable physical actions and continuity constraints.
6. Ensure the provider adapter generates and validates actual video; never silently substitute still images.
7. Align narration, dialogue, visual actions, sound cues, and subtitles using real timestamps.
8. Compose actual clips with Remotion/FFmpeg; Remotion is not the video-generation engine.
9. Add technical, motion, semantic, and synchronization quality checks.
10. Run unit/integration tests and preserve existing tech/meme workflows.
11. Generate and inspect a real 30–60 second Hindi sample when provider access is available.
12. Write `reports/LATEST_VIDEO_QUALITY_REPORT.md` and report limitations honestly.

## Critical constraints

- Do not edit before understanding the current flow.
- Do not assume the user's architecture description matches the current code.
- Do not use keyframes as a substitute for video clips.
- Do not swallow provider failures or fake success.
- Do not use equal scene durations or fabricate alignment.
- Do not freeze/duplicate frames or distort speech to conceal duration mismatch.
- Use verified provider API contracts and bounded retries.
- Protect credentials and control cost/concurrency.
- Block publication on mandatory quality-gate failures.
- A passing build is not proof of a working video pipeline.
- Clearly label mocked tests; do not call them real end-to-end tests.

## Key modules to inspect

Inspect these if present, otherwise find the actual equivalents:

- `src/story-agent.ts`
- `src/story/ai-video-provider.ts`
- `src/story/keyframe-designer.ts`
- `src/story/story-analyzer.ts`
- `src/story/video-composer.ts`
- `src/story/speech-aligner.ts`
- `src/story/whisper-aligner.ts`
- `src/story/animation-quality-gate.ts`
- `src/story/character-bible.ts`
- `src/remotion/renderer.ts`
- `src/remotion/Root.tsx`
- `src/remotion/components/ViralReelComposition.tsx`
- `src/remotion/components/KineticSubtitles.tsx`

## Scene-plan requirements

Every scene should carry a stable ID, narrative purpose, duration range, characters/reference IDs, environment, camera framing/movement, primary and secondary actions, expressions/emotional intent, lighting, narration/dialogue, sound cues, continuity constraints, start/end visual states, and expected visible evidence.

Actions must be observable. Example: for “Hanuman enters Lanka,” the plan should show him moving through the air toward and into the city, with appropriate environmental movement and camera tracking—not merely a portrait of Hanuman.

## Video provider requirements

- Separate image and video job types.
- Verify provider/model/endpoint/API contract before use.
- Poll async jobs to terminal state with bounded timeout.
- Validate downloaded clips using media probing and decoding.
- Retry transient errors with bounded backoff.
- Use configured fallback providers only where appropriate.
- Persist provider/model/job IDs and errors.
- Mark a scene failed if no valid clip exists.
- Never silently replace a failed clip with a still image.

## Synchronization requirements

Use word/sentence timestamps from Whisper or an equivalent aligner. Map narration/dialogue to scene beats and visual action windows. Do not divide audio duration evenly across scenes. Resolve mismatches by replanning/regeneration or bounded editing; never hide them with frozen frames, unnatural speech speed, or missing dialogue.

## Quality-gate requirements

Validate:

- Technical integrity: streams, codecs, resolution, frame rate, duration, decodability, black/corrupt frames, clipping.
- Motion: repeated/frozen frames and motion relative to intended scene action.
- Semantics: narration and scene intent versus what is actually visible.
- Synchronization: narration, dialogue, scene boundaries, action windows, and subtitles.
- Publication: mandatory failures block publishing; failed scenes may be regenerated within a bounded retry policy.

## Required tests

Cover missing video, still-image substitution, provider failure/timeout, semantic mismatch, audio/video duration mismatch, subtitle errors, audio gaps, character inconsistency, frozen frames, omitted scenes, fallback activation, corrupt MP4, successful full pass, and publication blocking.

## Required outputs

- `reports/CINEMATIC_VIDEO_ROOT_CAUSE.md`
- `reports/LATEST_VIDEO_QUALITY_REPORT.md`
- Contact sheet or equivalent visual-review artifact.
- Real 30–60 second Hindi sample video if provider access is available.
- Final report with root causes, changed files, tests, sample status, quality comparison, limitations, and estimated cost.

## Completion rule

Do not declare completion until a real sample has been generated and reviewed against its narration and the complete quality gate passes. If provider access prevents this, state that the task is not fully validated, finish all work possible, and identify the precise blocker.
