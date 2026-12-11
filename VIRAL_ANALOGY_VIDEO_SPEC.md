# Viral Analogy & 3D Cinematic Reel Specification (Inspired by Reference Video)

This document deconstructs the reference video (`गहरी नदी के ५० फुट बहते पानी के बीच Bridge का विशाल पिलर कैसे बनाया जाता है`) and establishes the engineering, narrative, camera choreography, and prompting standards now embedded into this repository's video generation engine.

---

## 1. Core Narrative Architecture (The Analogy Engine)

Every top-performing viral explainer and narrative reel follows this 5-beat cognitive framework:

```
[0s - 4s]  The Everyday Cognitive Paradox (Hook)
    │      "क्या आपने कभी गौर किया है यार? ५० फुट बहते पानी के बीच पिलर कैसे टिकता है?"
    ▼
[4s - 12s] The Common-Sense Dilemma & Busting Misconceptions
    │      "सीधा साइंस कहेगा कि गीला सीमेंट बह जाएगा... लोग सोचते हैं क्रेन से रख दिया जाता है, पर ये गलत है..."
    ▼
[12s - 22s] The Tangible Physical Analogy (The "Soda Can" Moment)
    │      Real-world household / tactile demonstration (inverted can in water showing air pocket & hydrostatic pressure).
    ▼
[22s - 40s] Step-by-Step Procedural 3D Revelation
    │      1. Driving corrugated steel sheet piles into riverbed bedrock.
    │      2. Pumping out water: river turns into bone-dry land inside.
    │      3. Subterranean drilling & rebar cage installation.
    │      4. Tremie pipe underwater concrete pouring with anti-washout admixtures.
    ▼
[End Payoff] Awe-Inspiring Payoff & Inspiring Moral
           Reverence for human ingenuity and harmony against raging nature.
```

---

## 2. Visual Graphics & Rendering Aesthetic

### Rendering Tier
- **Hyper-realistic 3D Cinematic CGI (Unreal Engine 5 / Octane / Redshift)**:
  - Physics-Based Rendering (PBR) materials: weathered corrugated steel sheet piles, wet reflective concrete with aggregate pockmarks, granite subterranean bedrock.
  - Fluid simulation: rushing white-water surface rapids, turbulent foam, underwater suspended silt and mud plumes billowing outwards.
  - Volumetric lighting: golden hour sunbeams and underwater aquatic caustics filtering down through deep blue/teal river depths.

### The "Cutaway" (X-Ray Perspective)
- Half of the structure is sliced open in 3D perspective so viewers simultaneously see:
  1. The turbulent raging river outside.
  2. The metallic barrier wall.
  3. The dry, active excavated interior workspace.
  4. Layered soil strata and subterranean granite bedrock below the riverbed.

---

## 3. Camera Choreography & Motion Grammar

Static frames do not hold attention. Frames must feature **continuous dynamic camera motion**:

1. **Split-Level / Waterline Dip (`SPLIT_LEVEL_WATERLINE` / `SPLIT_LEVEL_DIP`)**:
   - Camera starts above the water showing turbulent waves, then smoothly dips below the waterline, showing both above and below simultaneously.
2. **Vertical Strata Tilt (`STRATA_TILT`)**:
   - Continuous downward crane tilt from sky -> water surface -> deep river -> riverbed -> subterranean bedrock layers.
3. **Continuous Cinematic Push-In (`DYNAMIC_PUSH_IN`)**:
   - Slow, steady push-in towards the central mechanical / character interaction with subtle orbital parallax.
4. **Architectural Orbital Flyover (`CROSS_SECTION_ORBIT` / `ORBITAL_FLYOVER`)**:
   - 3D orbit around the cylindrical structure showing internal dry workspace against external raging water.

---

## 4. Master AI Video Prompt Template

When dispatching requests to AI video models (Google Veo 3.1 Lite, Replicate Wan2.1 14B, Fal.ai, Luma Dream Machine, Kling):

```text
Masterpiece 3D cinematic CGI animation, Unreal Engine 5 render, volumetric lighting, raytraced depth, continuous dynamic camera motion, 9:16 vertical full-screen video, 4K hyper-detailed.
Scene [X] Narrative Focus: [Specific Action or Milestone].
Cast & Staging: [Detailed physical features, attire, spatial placement].
Visual Analogy & Tangible Metaphor: [Relatable physical demonstration, e.g. inverted can in water, cross-section x-ray view].
Visual Fidelity: Hyper-realistic 3D cinematic CGI rendering, Octane aesthetic, raytraced subsurface scattering, volumetric god rays, physical fluid and particle dynamics, rich tactile surface textures.
Camera Direction: [e.g. Smooth continuous dynamic camera slowly pushing in with subtle orbital parallax, split-level waterline framing].
Negative Prompt: flat 2D cartoon, flash drawing, slideshow, static image, blurry, low resolution, ugly, disfigured, distorted face, bad anatomy, jittery shaky camera, text, watermark.
```

---

## 5. Codebase Integration Summary

| Module | Location | Enhancement Applied |
|---|---|---|
| **Character Bible** | `src/story/character-bible.ts` | Upgraded to 3D cinematic CGI Unreal Engine 5 aesthetic with volumetric lighting and PBR textures |
| **AI Video Provider** | `src/story/ai-video-provider.ts` | Added `buildCinematicScenePrompt` across Google Veo, Replicate Wan2.1, Fal.ai, and Luma |
| **Story Analyzer** | `src/story/story-analyzer.ts` | Added `visualAnalogy`, `cameraChoreography`, cutaway shots (`CROSS_SECTION_CUTAWAY`, `SPLIT_LEVEL_WATERLINE`, etc.) |
| **Story Agent** | `src/story-agent.ts` | Injected visual analogy, camera motion, and 3D CGI Unreal Engine 5 prompt layers into scene prompts |
| **Multi-Prompt Director**| `src/reelsmith/engine/multi-prompt-director.ts` | Implemented cognitive mystery hook, common-sense dilemma, tangible physical analogy, and 3D camera choreography |
