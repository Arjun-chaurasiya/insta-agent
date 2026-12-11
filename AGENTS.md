# ViralX Cinematic Video Engine Overhaul — Agent Instructions

## Mission

Transform the existing `insta-agent` video pipeline from an audio-led slideshow into a reliable cinematic AI video production system. Investigate the actual repository, identify root causes, implement fixes, run tests, render a real sample, inspect it, and report honestly.

**Definition of done:** a real 30–60 second Hindi story video contains genuine moving video footage, visuals that match the narration, synchronized audio/subtitles, and passes technical, motion, semantic, and synchronization checks. A successful TypeScript build alone is not completion.

## Operating rules

1. Inspect before editing. Never assume the described architecture matches the current repository.
2. Trace one real execution path end to end before proposing changes.
3. Produce a root-cause report before implementation, then continue through implementation and validation.
4. Preserve working features, especially tech/meme generation and existing publishing integrations.
5. Prefer targeted changes over wholesale rewrites. Reuse existing abstractions where sound.
6. Never present a still image held on screen as generated video. A keyframe is a reference, not a video clip.
7. Never silently replace failed video with an image or hide provider errors.
8. Never fake timestamps, motion, semantic scores, or successful test results.
9. Do not hardcode equal scene durations or stretch/freeze/duplicate frames to conceal missing footage.
10. Keep secrets out of source control and logs. Respect provider quotas, API costs, retry limits, and rate limits.
11. Use real documented provider APIs and verify model/endpoint availability before implementation.
12. If credentials or provider access are unavailable, implement/test what can be validated locally and clearly label unverified parts. Do not claim end-to-end success.
13. Before any live publication, preserve existing safeguards and require an explicit configured publishing mode. Prefer dry-run during development.
14. Do not weaken quality thresholds just to make tests pass.

## Repository discovery and audit

Start by inspecting the repository structure, package scripts, environment configuration, tests, deployment setup, and current git status. Do not overwrite user changes.

Inspect these paths if they exist; discover their actual equivalents if they do not:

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

Also trace audio generation, scene planning, provider polling, asset download/cache, image-to-video conversion, FFmpeg, Remotion timing, subtitle generation, final MP4 creation, and publishing gates.

Trace this complete path with concrete function names and data structures:

`STORY → SCRIPT → SCENE BREAKDOWN → KEYFRAMES/REFERENCES → VIDEO GENERATION → VOICEOVER/DIALOGUE → ALIGNMENT → COMPOSITION → SUBTITLES → FINAL MP4 → QUALITY GATE`

### Audit deliverable

Create `reports/CINEMATIC_VIDEO_ROOT_CAUSE.md` containing:

- Actual execution path and important functions/files.
- Where still images enter the final composition.
- Provider/model/endpoint actually used and whether it returns real video.
- Fallback behavior and whether failures are swallowed.
- How scene duration and timestamps are calculated.
- Whether rendering waits for all asynchronous provider jobs.
- How audio, dialogue, subtitles, and visuals are aligned.
- FFmpeg/Remotion behavior that may freeze, repeat, trim, or mis-sequence frames.
- Existing tests and quality-gate coverage.
- Root causes ranked by severity, with evidence (logs, code references, test results).
- Proposed minimal architecture and implementation sequence.

Do not begin broad refactoring until this report exists.

## Target production architecture

The pipeline must be audio-video co-directed. Understand the complete story, plan visual events and spoken content together, then generate and synchronize media.

Recommended flow:

1. Generate complete story/script.
2. Divide into meaningful narrative beats.
3. Create a scene-by-scene cinematic plan.
4. Define visible actions and expected visual states.
5. Define narration, dialogue, sound effects, and emotional intent.
6. Load/create character references and continuity constraints.
7. Generate actual video clips for scenes.
8. Generate narration/dialogue and obtain reliable timestamps.
9. Align clip action windows, narration, dialogue, subtitles, and sound.
10. Compose using Remotion/FFmpeg.
11. Validate the rendered output.
12. Publish only if all mandatory checks pass.

Audio and visuals are co-planned. The narration must not be treated as the sole timeline and visuals must not be generic decorative coverage.

## Cinematic scene director

Create or improve `src/story/cinematic-scene-director.ts` (or the repository's established equivalent).

Define strict typed scene data. Each scene should include:

- Stable scene ID and narrative purpose/beat.
- Target duration range, not an arbitrary fixed duration.
- Characters present and their reference IDs.
- Environment, time of day, and spatial layout.
- Camera framing, angle, and movement.
- Main physical action with observable start → middle → end states.
- Secondary actions, facial expression, emotion, and interactions.
- Environmental movement (wind, water, crowds, fire, foliage, etc.) where appropriate.
- Lighting, color, and visual style.
- Narration text and dialogue assigned to the scene.
- Sound effects/music cues.
- Continuity constraints from preceding/following scenes.
- Expected visible evidence that can later be checked by visual QA.
- Provider constraints and generation settings.

Avoid vague instructions such as “show Hanuman” or “beautiful forest.” Describe visible movement and composition. Example: “Hanuman flies forward above moving ocean waves; garments and tail respond to the wind; the camera tracks alongside him and reveals Lanka ahead.”

Do not force motion into scenes where a deliberate still shot is narratively appropriate. The plan should specify intended motion level so QA can judge it correctly.

## Real video generation and provider handling

Audit the existing provider adapter before adding providers. Use Google Veo through Vertex AI as primary only if credentials, region, model, endpoint, and API contract are verified. Use existing configured alternatives (for example Replicate, Fal, Kling, or Luma) only where the repository and current provider terms/API support them.

Requirements:

- Distinguish image-generation jobs from video-generation jobs in types and runtime validation.
- Poll asynchronous jobs until terminal state, with bounded timeout and cancellation.
- Validate downloaded media with `ffprobe`/equivalent: duration, video stream, dimensions, frame rate, and decodability.
- Retry transient failures with bounded exponential backoff and jitter.
- Use fallback providers only for eligible failures and record each attempt.
- Preserve provider/model/job IDs and error details in structured logs.
- Never silently substitute a still image for a failed video.
- If no valid clip can be generated, mark that scene failed and block final publication.
- Keep cost budgets, concurrency limits, request deduplication, and cache keys.
- Use reference images/character references only through supported provider capabilities; do not claim identity consistency if unsupported.

## Character continuity

Improve `src/story/character-bible.ts` or its equivalent.

Maintain stable character descriptions and references for face, body proportions, clothing, jewelry, hairstyle, skin tone, age presentation, weapons/accessories, and distinctive features.

Pass reference assets consistently when supported. Record which references were supplied to each generation. Validate continuity across sampled frames; report uncertainty rather than inventing a pass. Avoid accidentally changing a character's identity between adjacent scenes.

## Audio/video synchronization

Create or improve `src/story/av-sync-engine.ts` or the existing alignment module.

Support:

- Word-level and sentence-level audio timestamps.
- Narration and dialogue tracks with speaker identity.
- Scene-level narration ranges.
- Visual action windows within generated clips.
- Subtitle word/phrase timestamps.
- Sound-effect cue timestamps.
- Explicit offset, trim, and time-stretch metadata (with safe bounds).

Use Whisper word timestamps or a suitable forced-alignment tool. Validate timestamp monotonicity and coverage. Do not divide total narration duration evenly across scenes.

Generated video duration and narration duration may differ. Resolve differences by replanning/regenerating, selecting appropriate clip ranges, or making carefully bounded edits. Do not unnaturally speed up speech, freeze frames, or cut important dialogue to hide a mismatch.

For each scene, compare:
1. What the narration/dialogue says at that time.
2. What the scene plan says should be visible.
3. What the generated footage actually shows.

## Composition and subtitles

Remotion is the final composition/rendering engine, not the AI video-generation engine.

Improve the existing Remotion/FFmpeg path without duplicating responsibilities:

- Compose actual video clips, not held keyframes masquerading as footage.
- Preserve intended clip timing and frame rate.
- Use natural cuts/transitions and avoid unnecessary effects.
- Mix narration, dialogue, music, and sound effects with measured loudness and true-peak control.
- Avoid fixed gain boosts that can clip.
- Keep subtitle timing tied to actual audio alignment.
- Render legible Hindi Devanagari text, including conjuncts and line wrapping.
- Avoid subtitle overlap, premature display, and late disappearance.
- Verify final audio/video stream durations and synchronization after encoding.

Target vertical output unless existing product configuration says otherwise:

- 1080 × 1920, 9:16.
- Consistent 30 or 60 FPS.
- MP4, H.264 video, AAC audio.
- 44.1 kHz or 48 kHz audio as supported by the established pipeline.

## Quality gate

Improve `src/story/animation-quality-gate.ts` or its equivalent. The gate must return structured findings, evidence, and pass/fail status. Separate mandatory failures from advisory warnings.

### Technical checks

- MP4 parses and decodes.
- Expected video and audio streams exist.
- Resolution, aspect ratio, codec, frame rate, and duration are valid.
- Detect black frames, corrupt frames, missing media, unexpected silence, clipping, and stream-duration mismatch.

### Motion checks

- Sample frames over time and calculate frame differences/optical flow or another suitable motion signal.
- Detect repeated/frozen frames and unusually low motion.
- Compare measured motion with the scene plan's intended motion level; do not automatically reject intentional static shots.
- Identify the exact scene/time range for failures.

### Semantic checks

Use a multimodal model on representative frames or short sampled clips. Compare narration + scene intent with visible content. Return structured evidence and confidence, not just an unexplained score.

Example:
- Narration/intent: Hanuman flying over the ocean.
- Actual footage: Hanuman standing in a forest.
- Result: FAIL, with mismatch evidence.

### Synchronization checks

- Narration/dialogue coverage and timing.
- Scene boundary alignment.
- Subtitle-to-word alignment.
- Audio gaps, overlaps, truncation, and unexpected silence.
- Visual action timing against narration meaning.

### Publication rule

A mandatory failure blocks publication. Regenerate only failed scenes where possible, recompose, and rerun the complete final-video gate. Bound regeneration attempts and stop with a clear failure state when exhausted.

## Reports and artifacts

Generate `reports/LATEST_VIDEO_QUALITY_REPORT.md` for every completed sample run, including:

- Story/job ID and timestamp.
- Provider/model and generation job IDs.
- Scene count and per-scene status.
- Video generation attempts, failures, and fallback usage.
- Actual video/audio durations and stream metadata.
- Motion analysis findings.
- Semantic consistency findings and confidence.
- Audio/video and subtitle synchronization results.
- Final quality score (with documented calculation).
- Mandatory failures and warnings.
- Publish/blocked decision.
- Approximate provider cost, with assumptions and unknowns clearly identified.

Save a contact sheet of representative frames and, where feasible, a scene-by-scene narration-versus-visual review artifact. Do not commit large generated media unless repository policy expects it; use the configured artifact storage.

## Testing requirements

Add meaningful unit, integration, and end-to-end tests. Include at least:

1. Audio exists but video is missing.
2. Still image is incorrectly passed as video.
3. Provider returns a terminal failure.
4. Visual content conflicts with narration.
5. Video is shorter than narration.
6. Audio is shorter than video.
7. Subtitle timestamps are incorrect.
8. Scene transition creates an audio gap.
9. Character appearance changes unexpectedly.
10. Clip contains frozen/repeated frames.
11. Scene is omitted from final composition.
12. Provider job times out.
13. Eligible fallback provider is activated.
14. Final MP4 is corrupt or undecodable.
15. All scenes pass and publication is permitted.
16. Publication is blocked after any mandatory quality failure.

Use deterministic fixtures for unit tests. Use real provider-generated sample assets for integration tests only when credentials/access are available. Clearly distinguish mocked tests from real provider tests. Never label a mocked test as end-to-end validation.

## Execution phases

### Phase 1 — Audit
Inspect repository and trace one complete run. Write `reports/CINEMATIC_VIDEO_ROOT_CAUSE.md` with evidence.

### Phase 2 — Design
Document the minimal target architecture, typed data contracts, failure states, and migration plan. Identify what can be reused.

### Phase 3 — Scene planning and continuity
Implement/improve the cinematic scene director and character bible. Add tests.

### Phase 4 — Actual video generation
Correct provider selection, polling, downloads, validation, retry/fallback behavior, and failure propagation. Add tests.

### Phase 5 — Alignment and composition
Implement robust audio/video alignment, Remotion composition, FFmpeg handling, audio mix, and subtitle synchronization. Add tests.

### Phase 6 — Quality gate
Implement technical, motion, semantic, and synchronization checks. Ensure publication is blocked on mandatory failures.

### Phase 7 — End-to-end proof
Generate a real 30–60 second Hindi story video using configured providers. Inspect sampled frames/contact sheet and compare every scene with narration. Play/listen to the final MP4 or use equivalent media inspection. Run the complete gate and save reports/artifacts.

### Phase 8 — Regression and final report
Run existing tests/build/lint and verify tech/meme workflows remain intact. Report regressions honestly.

Do not stop after Phase 1. Continue through all phases unless blocked by a concrete dependency, missing credential, API restriction, or user decision. If blocked, complete all independent work and list the exact blocker and next action.

## Acceptance checklist

- [ ] Real AI-generated moving video footage is present.
- [ ] No silent image fallback is used as video.
- [ ] Important visual events correspond to narration.
- [ ] Character continuity is maintained or limitations are reported.
- [ ] Scene timing is derived from real alignment, not equal division.
- [ ] Audio, dialogue, subtitles, and visuals are synchronized.
- [ ] No unexplained frozen/repeated frames.
- [ ] No missing scenes or hidden provider failures.
- [ ] Final MP4 passes technical, motion, semantic, and sync gates.
- [ ] A real 30–60 second Hindi sample has been generated and reviewed.
- [ ] Existing tech/meme generation still works.
- [ ] Existing publishing integration remains functional and gated by quality.
- [ ] Tests, build, and lint results are reported accurately.
- [ ] Cost estimate and remaining limitations are documented.

## Final response format

At completion, provide:

1. Root causes identified, with evidence.
2. Files modified and created.
3. Architectural changes.
4. Tests/build/lint executed and exact results.
5. Whether a real provider-generated sample was produced (or why not).
6. Sample artifact/report locations.
7. Before-versus-after quality assessment based on inspected output.
8. Remaining limitations and concrete blockers.
9. Estimated cost per video and assumptions.
10. Confirmation that publishing remains blocked unless mandatory quality checks pass.

**Start now with Phase 1. Inspect the actual repository and current working tree. Do not ask the user to repeat architecture details already present in this file.**
