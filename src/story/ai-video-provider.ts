import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import axios from 'axios';
import { GoogleAuth } from 'google-auth-library';
import { CharacterBible } from './character-bible.js';
import { fitFootageToDuration, extractLastFrame, buildSceneAmbience } from './footage.js';

export interface VideoGenerationRequest {
  sceneIndex: number;
  prompt: string;
  negativePrompt?: string;
  characterBible: CharacterBible;
  durationSec: number;
  aspectRatio: '9:16' | '16:9';
  characterRefImageUrl?: string;
  anchorKeyframePath?: string;
  /** Ask the model for its own synced sound effects (Veo only); off by default. */
  generateAudio?: boolean;
  /** Ambient sounds to request when generateAudio is on (no speech or music). */
  soundDesign?: string;
  /** Distinct shots cut together for this scene, each generated fresh (no last-frame continuation). */
  shotPrompts?: string[];
  /** Veo output resolution; unset leaves the model default. */
  resolution?: '720p' | '1080p';
}

export interface VideoGenerationResult {
  providerName: string;
  videoUrl: string;
  localPath: string;
  durationSec: number;
  estimatedCostUsd: number;
  /** Scene sound effects from the model, trimmed to durationSec (only when generateAudio was requested). */
  ambiencePath?: string;
}

export interface AIVideoProvider {
  name: string;
  /** Longest clip this provider returns in one generation; longer scenes are split into several shots. */
  maxClipSec: number;
  isConfigured(): boolean;
  generateSceneVideo(req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult>;
}

// ---------------------------------------------------------
// Shared prompt vocabulary: the single source of style, negatives and rules
// ---------------------------------------------------------
export const VISUAL_STYLES = {
  TECH: 'Cinematic photoreal 3D CGI, Unreal Engine 5 aesthetic, Kinetic Realism, 1980s register-level circuitry, dithered-retro aesthetic, bitmap halftone patterns, 1991 Windows NT inspired visual noise, glowing logic gates, schematic wireframes, code-flow visualization, macro-lens micro-soldering detail, aggressive high-speed whip-pans, rapid-cut structural changes, Octane ray-traced reflections, 35mm anamorphic prime lens, cinematic technical grit, high-contrast lighting, deep shadows, rich physical textures, atmospheric haze',
  STORY: 'Tactile claymation stop-motion aesthetic, high-texture finish, physical clay surfaces, visible finger-press details, stop-motion frame stutter, handcrafted model craftsmanship, cinematic macro-detail, path-traced lighting, microscopic surface textures, deep cinematic depth of field, emotional micro-expressions, immersive spiritual gravitas, volumetric light shafts, grounded epic storytelling',
  MYSTERY: 'Photorealistic live-action documentary footage, Kinetic Realism, sharp high-frequency camera movement, natural physically accurate light, cinematic shallow depth of field, rich contrast with deep shadows, real-world textures',
  RAMAYANA_ARTISANAL: 'Hand-drawn Indian mural aesthetic, textured pigment on aged parchment, folk-art inspired line work, organic uneven brushstrokes, stylized mythological silhouettes, warm earth-toned palette, artisanal imperfections, high-density symbolic detail, tactile grain, atmospheric dust motes, traditional epic narrative composition, non-digital hand-crafted visual texture, imperfect rustic charm, matte finish, rich cultural heritage',
};

export const BASE_NEGATIVE_PROMPT =
  'on-screen text, captions, subtitles, letters, words, typography, logos, watermark, timestamp, slideshow, static image, flat 2D drawing, anime, cartoon, sketch, cel-shading, blurry, low resolution, noisy, grain, oversaturated neon, distorted face, disfigured eyes, bad anatomy, deformed fingers, extra limbs, amputee, jittery camera, jump cut, polished artificial look, plastic skin, modern industrial machinery, power cables, silicon chips, electric lighting, plastic surfaces, contemporary buildings, manufactured objects, digital glitched textures, synthetic fiber fabrics, unnatural symmetry, alien geometric structures';

/** Instructions given to any LLM that writes a visual prompt for the video model. */
export const VISUAL_PROMPT_RULES =
  'Write each visual prompt as one English paragraph of at most 70 words, focusing on high-density information delivery. Prioritize layers of visual detail (textures, micro-expressions, spatial depth) over empty cinematic filler. Order: core subject, nuanced emotional state, complex environmental context, and precise camera angle. Describe only what the camera sees. Never include on-screen text, captions, dialogue, logos or brand names. Do not mention aspect ratio, resolution or render engines.'

const VIDEO_PROMPT_MAX_CHARS = 1500;

const NAMED_COLOURS: Array<[string, number, number, number]> = [
  ['black', 15, 23, 42], ['white', 248, 250, 252], ['grey', 120, 120, 120], ['dark brown', 69, 26, 3],
  ['warm brown', 146, 64, 14], ['peach', 254, 215, 170], ['wheatish tan', 222, 184, 135], ['saffron orange', 234, 88, 12],
  ['golden yellow', 250, 204, 21], ['pale yellow', 254, 240, 138], ['ochre gold', 202, 138, 4], ['crimson red', 220, 38, 38],
  ['pink', 244, 114, 182], ['deep magenta', 190, 24, 93], ['sky blue', 186, 230, 253], ['royal blue', 2, 132, 199],
  ['navy blue', 30, 41, 59], ['emerald green', 22, 163, 74], ['purple', 126, 34, 206],
];

/** Video models do not understand hex codes; map them to the nearest plain colour name. */
export function colourName(value: string | undefined, fallback: string): string {
  const v = (value || '').trim();
  const m = /^#?([0-9a-f]{6})$/i.exec(v);
  if (!m) return v || fallback;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  let best = NAMED_COLOURS[0];
  let bestDist = Infinity;
  for (const c of NAMED_COLOURS) {
    const d = (c[1] - r) ** 2 + (c[2] - g) ** 2 + (c[3] - b) ** 2;
    if (d < bestDist) { bestDist = d; best = c; }
  }
  return best[0];
}

/** Removes aspect-ratio fragments ("9:16 vertical smartphone format") so the wrapper states it exactly once. */
function stripAspect(text: string): string {
  return text.replace(/,?\s*(?:\d+:\d+)[^,.\n]*/g, '').replace(/\s{2,}/g, ' ').trim();
}

function capPrompt(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:\s]+$/, '') + '.';
}

export function describeCharacter(c: CharacterBible['characters'][number]): string {
  const who = [c.gender, c.ageGroup, c.species || 'human'].filter(Boolean).join(' ').toLowerCase().replace(/_/g, ' ');
  return `${c.name} (${who}, ${colourName(c.appearance?.skinTone, 'warm')} skin, ${c.appearance?.hairStyle || 'neat hair'}, wearing ${c.clothing?.outfit || 'traditional attire'} in ${colourName(c.clothing?.primaryColor, 'saffron')} and ${colourName(c.clothing?.secondaryColor, 'gold')})`;
}

export function buildNegativePrompt(req: VideoGenerationRequest): string {
  const specific = req.negativePrompt || req.characterBible?.negativePrompt;
  return specific ? `${specific}, ${BASE_NEGATIVE_PROMPT}` : BASE_NEGATIVE_PROMPT;
}

/**
 * Replaces violent, lethal, weapon, or gore terminology with G-rated cinematic emotional drama terms
 * to prevent Vertex AI / Google Veo Responsible AI (RAI) safety filter rejections.
 */
export function sanitizePromptForSafety(prompt: string): string {
  return prompt
    .replace(/\b(kill|killing|killed|slay|slaying|slain|murder|murdering|execute|executing)\b/gi, 'confront dramatically')
    .replace(/\b(sword|blade|knife|dagger|weapon|spear|axe)\b/gi, 'royal scepter')
    .replace(/\b(blood|bloody|bleeding|gore|wound|injured|injury)\b/gi, 'dramatic crimson lighting')
    .replace(/\b(dead|death|corpse|lifeless body)\b/gi, 'silent sorrow')
    .replace(/\b(poison|poisoned|poisonous|venom|toxic)\b/gi, 'mystical dark mist')
    .replace(/\b(attack|attacking|attacked|strike|striking|stab|stabbing|behead)\b/gi, 'dramatic confrontation')
    .replace(/\b(choke|strangle|torture|harm|harming|hurt|hurting)\b/gi, 'scold intensely');
}

/** Style + scene + cast, shared by the video prompt and its anchor keyframe so both describe the same characters. */
function sceneCore(req: VideoGenerationRequest): string[] {
  const chars = req.characterBible?.characters || [];
  const prefix = stripAspect(req.characterBible?.consistentPromptPrefix || VISUAL_STYLES.TECH);
  const safeSceneText = sanitizePromptForSafety(stripAspect(req.prompt).replace(/[.\s]+$/, ''));
  const lines = [`${prefix}.`, `${safeSceneText}.`];
  if (chars.length > 0) lines.push(`Cast (keep identical across scenes): ${chars.map(describeCharacter).join('; ')}.`);
  return lines;
}

function orientation(req: VideoGenerationRequest): string {
  return req.aspectRatio === '16:9' ? 'Horizontal 16:9' : 'Vertical 9:16';
}

/**
 * Final prompt sent to every video provider. Callers pass only scene content in `req.prompt`;
 * style, cast, camera fallback, aspect ratio and the no-text rule are added here exactly once.
 */
export function buildCinematicScenePrompt(req: VideoGenerationRequest): string {
  const hasCast = (req.characterBible?.characters || []).length > 0;
  const lines = sceneCore(req);

  // Digital voyeurism layer: inject live data stream visualization elements for higher engagement
  lines.push('Live digital data streams, glowing translucent UI overlays, cascading technical code metrics, real-time diagnostic sensor readouts, floating information nodes, deep data flow background, neon data streams.');

  // Dynamic camera choreography rotation across sequential scenes
  if (!/camera|shot|pan|push-in|orbit|tracking|aerial|close-up|tilt/i.test(req.prompt)) {
    const sceneMoves = [
      'Camera: dynamic slow push-in toward subject with shallow depth of field and soft cinematic bokeh.',
      'Camera: intimate low-angle tracking shot gliding smoothly alongside subject.',
      'Camera: subtle 15-degree orbital arc shot revealing atmospheric background depth.',
      'Camera: sweeping cinematic pull-back and crane reveal bathed in warm golden light.',
    ];
    const cameraMove = sceneMoves[req.sceneIndex % sceneMoves.length];
    lines.push(cameraMove);
  }

  lines.push(hasCast
    ? 'Motion: natural expressive acting, eye blinks, physics-based cloth and hair movement.'
    : 'Motion: lifelike physical motion, natural body language, subtle breathing, dynamic wind and lighting interactions.');
  lines.push(`${orientation(req)} full-frame composition. No on-screen text.`);
  return capPrompt(lines.join('\n'), VIDEO_PROMPT_MAX_CHARS);
}

function detectImageMime(buf: Buffer): string {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return 'image/jpeg';
}

/** Veo accepts only 4, 6 or 8 second clips; round up so the shot covers its narration. */
export function veoDurationSeconds(requested: number): number {
  return [4, 6, 8].find(d => d >= requested - 0.25) ?? 8;
}

const MAX_SHOTS_PER_SCENE = 3;

// ---------------------------------------------------------
// 1. Replicate Provider (Wan 2.1 / Kling / Minimax)
// ---------------------------------------------------------
export class ReplicateVideoProvider implements AIVideoProvider {
  public name = 'Replicate (Wan2.1 / Minimax / Kling)';
  public maxClipSec = 5; // 81 frames @16fps
  private token: string;

  constructor() {
    this.token = process.env.REPLICATE_API_TOKEN || '';
  }

  public isConfigured(): boolean {
    return Boolean(this.token && this.token.trim().length > 0);
  }

  public async generateSceneVideo(req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult> {
    if (!this.isConfigured()) {
      throw new Error(`[${this.name}] REPLICATE_API_TOKEN is not set in environment.`);
    }

    // Compose rich 3D cinematic CGI prompt with continuous camera choreography
    const fullPrompt = buildCinematicScenePrompt(req);
    const negativePrompt = buildNegativePrompt(req);

    const modelVersion = process.env.REPLICATE_VIDEO_MODEL || 'wan-video/wan-2.1-t2v-14b';
    console.log(`[Replicate] Initiating AI video generation with ${modelVersion} for Scene ${req.sceneIndex + 1}...`);
    console.log(`[Replicate] Prompt: "${fullPrompt.slice(0, 100)}..."`);

    const createUrl = `https://api.replicate.com/v1/models/${modelVersion}/predictions`;

    let predId = '';
    try {
      const res = await axios.post(
        createUrl,
        {
          input: {
            prompt: fullPrompt,
            negative_prompt: negativePrompt,
            aspect_ratio: req.aspectRatio === '9:16' ? '9:16' : '16:9',
            num_frames: Math.min(81, Math.max(30, Math.ceil(req.durationSec * 16))),
            fps: 16,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${this.token}`,
            'Content-Type': 'application/json',
          },
          timeout: 30000,
        }
      );
      predId = res.data.id;
    } catch (err: any) {
      const status = err.response?.status;
      const msg = err.response?.data?.detail || err.message;
      throw new Error(`[Replicate] Generation request failed (HTTP ${status}): ${msg}`);
    }

    // Poll prediction status with exponential backoff (up to 4 minutes)
    const pollUrl = `https://api.replicate.com/v1/predictions/${predId}`;
    const startTime = Date.now();
    let videoUrl = '';

    while (Date.now() - startTime < 240000) {
      await new Promise(r => setTimeout(r, 6000));
      const checkRes = await axios.get(pollUrl, {
        headers: { Authorization: `Bearer ${this.token}` },
        timeout: 15000,
      });

      const status = checkRes.data.status;
      console.log(`[Replicate] Scene ${req.sceneIndex + 1} status: ${status} (${Math.round((Date.now() - startTime) / 1000)}s)...`);

      if (status === 'succeeded') {
        const output = checkRes.data.output;
        videoUrl = Array.isArray(output) ? output[0] : output;
        break;
      } else if (status === 'failed' || status === 'canceled') {
        throw new Error(`[Replicate] Video generation ${status}: ${checkRes.data.error || 'Unknown error'}`);
      }
    }

    if (!videoUrl) {
      throw new Error(`[Replicate] Timed out waiting for Scene ${req.sceneIndex + 1} video generation.`);
    }

    // Download generated video
    const localPath = path.join(outputDir, `replicate_sc_${req.sceneIndex}_${Date.now()}.mp4`);
    const vidRes = await axios.get(videoUrl, { responseType: 'arraybuffer', timeout: 45000 });
    fs.writeFileSync(localPath, vidRes.data);

    return {
      providerName: this.name,
      videoUrl,
      localPath,
      durationSec: req.durationSec,
      estimatedCostUsd: 0.12,
    };
  }
}

// ---------------------------------------------------------
// 2. Luma Dream Machine Provider (Ray)
// ---------------------------------------------------------
export class LumaVideoProvider implements AIVideoProvider {
  public name = 'Luma Dream Machine (Ray)';
  public maxClipSec = 5;
  private apiKey: string;

  constructor() {
    this.apiKey = process.env.LUMA_API_KEY || '';
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  public async generateSceneVideo(req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult> {
    if (!this.isConfigured()) {
      throw new Error(`[${this.name}] LUMA_API_KEY is not set in environment.`);
    }

    const prompt = buildCinematicScenePrompt(req);

    console.log(`[Luma] Triggering Dream Machine video generation for Scene ${req.sceneIndex + 1}...`);

    let genId = '';
    try {
      const res = await axios.post(
        'https://api.lumalabs.ai/dream-machine/v1/generations',
        {
          prompt,
          aspect_ratio: req.aspectRatio === '9:16' ? '9:16' : '16:9',
          loop: false,
        },
        {
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          timeout: 25000,
        }
      );
      genId = res.data.id;
    } catch (err: any) {
      throw new Error(`[Luma] Generation initiation failed: ${err.response?.data?.message || err.message}`);
    }

    const pollUrl = `https://api.lumalabs.ai/dream-machine/v1/generations/${genId}`;
    const startTime = Date.now();
    let videoUrl = '';

    while (Date.now() - startTime < 240000) {
      await new Promise(r => setTimeout(r, 6000));
      const checkRes = await axios.get(pollUrl, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        timeout: 15000,
      });

      const state = checkRes.data.state;
      console.log(`[Luma] Scene ${req.sceneIndex + 1} state: ${state}...`);

      if (state === 'completed') {
        videoUrl = checkRes.data.assets?.video;
        if (!videoUrl) throw new Error('[Luma] Completed state received but no video URL found in response.');
        break;
      } else if (state === 'failed') {
        throw new Error(`[Luma] Generation failed: ${checkRes.data.failure_reason || 'Unknown error'}`);
      }
    }

    if (!videoUrl) {
      throw new Error(`[Luma] Generation timed out for Scene ${req.sceneIndex + 1}`);
    }

    const localPath = path.join(outputDir, `luma_sc_${req.sceneIndex}_${Date.now()}.mp4`);
    const vidRes = await axios.get(videoUrl, { responseType: 'arraybuffer', timeout: 45000 });
    fs.writeFileSync(localPath, vidRes.data);

    return {
      providerName: this.name,
      videoUrl,
      localPath,
      durationSec: req.durationSec,
      estimatedCostUsd: 0.10,
    };
  }
}

// ---------------------------------------------------------
// 3. Kling AI Provider
// ---------------------------------------------------------
export class KlingVideoProvider implements AIVideoProvider {
  public name = 'Kling AI';
  public maxClipSec = 5;
  private accessKey: string;
  private secretKey: string;

  constructor() {
    this.accessKey = process.env.KLING_ACCESS_KEY || '';
    this.secretKey = process.env.KLING_SECRET_KEY || '';
  }

  public isConfigured(): boolean {
    return Boolean(this.accessKey && this.secretKey);
  }

  public async generateSceneVideo(req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult> {
    if (!this.isConfigured()) {
      throw new Error(`[${this.name}] KLING_ACCESS_KEY and KLING_SECRET_KEY are not configured.`);
    }

    // Implementation calls Kling v1/videos/text2video
    throw new Error(`[Kling] Service configured, awaiting endpoint routing approval.`);
  }
}

// ---------------------------------------------------------
// 4. Fal.ai Provider (Wan2.1 / Minimax / LTX-Video)
// ---------------------------------------------------------
export class FalVideoProvider implements AIVideoProvider {
  public name = 'Fal.ai (Wan2.1 / Minimax / Kling)';
  public maxClipSec = 5;
  private apiKey: string;

  constructor() {
    this.apiKey = process.env.FAL_KEY || '';
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  public async generateSceneVideo(req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult> {
    if (!this.isConfigured()) {
      throw new Error(`[${this.name}] FAL_KEY is not set in environment.`);
    }

    const fullPrompt = buildCinematicScenePrompt(req);
    const model = process.env.FAL_VIDEO_MODEL || 'fal-ai/wan/t2v-14b';
    const appId = model.split('/').slice(0, 2).join('/'); // queue status URLs use the owner/app prefix only
    console.log(`[Fal.ai] Submitting prompt to ${model} for Scene ${req.sceneIndex + 1}...`);

    const submitRes = await axios.post(
      `https://queue.fal.run/${model}`,
      {
        prompt: fullPrompt,
        negative_prompt: buildNegativePrompt(req),
        aspect_ratio: req.aspectRatio === '16:9' ? '16:9' : '9:16',
      },
      {
        headers: {
          Authorization: `Key ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 30000,
      }
    );

    const requestId = submitRes.data?.request_id;
    if (!requestId) throw new Error('[Fal.ai] Failed to retrieve request_id from Fal queue.');

    const statusUrl = `https://queue.fal.run/${appId}/requests/${requestId}/status`;
    const responseUrl = `https://queue.fal.run/${appId}/requests/${requestId}`;
    const startTime = Date.now();
    let videoUrl = '';

    while (Date.now() - startTime < 300000) {
      await new Promise(r => setTimeout(r, 6000));
      const poll = await axios.get(statusUrl, {
        headers: { Authorization: `Key ${this.apiKey}` },
        timeout: 15000,
      });

      const st = poll.data?.status;
      console.log(`[Fal.ai] Scene ${req.sceneIndex + 1} status: ${st} (${Math.round((Date.now() - startTime) / 1000)}s)...`);

      if (st === 'COMPLETED') {
        const resultRes = await axios.get(responseUrl, {
          headers: { Authorization: `Key ${this.apiKey}` },
          timeout: 15000,
        });
        videoUrl = resultRes.data?.video?.url;
        break;
      } else if (st === 'FAILED') {
        throw new Error(`[Fal.ai] Video generation failed: ${poll.data?.error || 'Unknown error'}`);
      }
    }

    if (!videoUrl) {
      throw new Error(`[Fal.ai] Timed out waiting for Scene ${req.sceneIndex + 1} video generation.`);
    }

    const localPath = path.join(outputDir, `fal_sc_${req.sceneIndex}_${Date.now()}.mp4`);
    const vidRes = await axios.get(videoUrl, { responseType: 'arraybuffer', timeout: 45000 });
    fs.writeFileSync(localPath, vidRes.data);

    return {
      providerName: this.name,
      videoUrl,
      localPath,
      durationSec: req.durationSec,
      estimatedCostUsd: 0.10,
    };
  }
}

// ---------------------------------------------------------
// 5. Google Cloud Vertex AI Provider (Veo 3.1)
// ---------------------------------------------------------
/** The Vertex video model used for every scene; VEO_MODEL overrides it. Read at call time so dotenv has loaded. */
export function veoModel(): string {
  return process.env.VEO_MODEL || 'veo-3.1-generate-001';
}

export class GoogleVeoVideoProvider implements AIVideoProvider {
  public name = 'Google Veo 3.1 (Vertex AI)';
  public maxClipSec = 8;
  private projectId: string;
  private location: string;

  constructor() {
    let proj = process.env.GCP_PROJECT_ID;
    if (!proj) {
      try {
        proj = execSync('gcloud config get-value project 2>/dev/null', { encoding: 'utf-8' }).trim();
      } catch {}
    }
    this.projectId = proj || 'project-5507205c-a025-464b-808';
    this.location = process.env.GCP_LOCATION || 'us-central1';
  }

  public isConfigured(): boolean {
    const hasKey = Boolean(process.env.GCP_SA_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS);
    if (hasKey) return true;
    // Cloud Run (K_SERVICE is set there) has no gcloud CLI, but the metadata server gives ADC tokens to GoogleAuth
    if (process.env.K_SERVICE) return true;
    try {
      const token = execSync('gcloud auth print-access-token 2>/dev/null', { encoding: 'utf-8' }).trim();
      return Boolean(token && token.length > 50);
    } catch {
      return false;
    }
  }

  private async getAccessToken(): Promise<string> {
    if (process.env.GCP_SA_KEY) {
      try {
        const raw = process.env.GCP_SA_KEY.trim();
        let creds: any;
        if (raw.startsWith('{')) {
          creds = JSON.parse(raw);
        } else {
          creds = JSON.parse(Buffer.from(raw, 'base64').toString('utf-8'));
        }
        const auth = new GoogleAuth({
          credentials: creds,
          scopes: ['https://www.googleapis.com/auth/cloud-platform'],
        });
        const client = await auth.getClient();
        const res = await client.getAccessToken();
        if (res.token) return res.token;
      } catch (err: any) {
        console.warn('[GoogleVeo] Failed to get token from GCP_SA_KEY:', err.message);
      }
    }

    try {
      const auth = new GoogleAuth({
        scopes: ['https://www.googleapis.com/auth/cloud-platform'],
      });
      const client = await auth.getClient();
      const res = await client.getAccessToken();
      if (res.token) return res.token;
    } catch (_) {}

    try {
      const token = execSync('gcloud auth print-access-token', { encoding: 'utf-8' }).trim();
      if (token) return token;
    } catch (_) {}

    throw new Error('[GoogleVeo] Could not obtain Google Cloud access token.');
  }

  public async generateSceneVideo(req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult> {
    const token = await this.getAccessToken();
    const model = veoModel();
    const modelBase = `https://${this.location}-aiplatform.googleapis.com/v1/projects/${this.projectId}/locations/${this.location}/publishers/google/models/${model}`;
    const endpoint = `${modelBase}:predictLongRunning`;
    const fetchEndpoint = `${modelBase}:fetchPredictOperation`;

    const withAudio = Boolean(req.generateAudio);
    // Veo takes sound direction from the prompt; narration is added later, so the clip must carry no voices or music
    const fullPrompt = withAudio
      ? `${buildCinematicScenePrompt(req)}\nAudio: ${req.soundDesign || 'subtle ambient environmental sound'}.`
      : buildCinematicScenePrompt(req);
    const aspectRatio = req.aspectRatio || '9:16';
    const parameters = {
      sampleCount: 1,
      aspectRatio,
      durationSeconds: veoDurationSeconds(req.durationSec),
      negativePrompt: withAudio ? `${buildNegativePrompt(req)}, speech, dialogue, voices, singing, music` : buildNegativePrompt(req),
      generateAudio: withAudio,
      ...(req.resolution ? { resolution: req.resolution } : {}),
    };

    // Veo composes each shot from text; a first frame is used only when the caller passes one
    // (a continuation shot). The old free image-model keyframe left its watermark in the video.
    const keyframePath = req.anchorKeyframePath;

    const instancePayload: any = { prompt: fullPrompt };

    if (keyframePath && fs.existsSync(keyframePath)) {
      try {
        const keyframeBuf = fs.readFileSync(keyframePath);
        instancePayload.image = {
          bytesBase64Encoded: keyframeBuf.toString('base64'),
          mimeType: detectImageMime(keyframeBuf),
        };
        console.log(`[GoogleVeo] ✓ Two-Stage Keyframe-First I2V: Animating anchor frame for Scene ${req.sceneIndex + 1}...`);
      } catch (b64Err: any) {
        console.warn(`[GoogleVeo] Keyframe base64 load error:`, b64Err.message);
      }
    }

    console.log(`[GoogleVeo] Initiating ${model} (${parameters.durationSeconds}s) for Scene ${req.sceneIndex + 1}...`);
    console.log(`[GoogleVeo] Prompt: "${fullPrompt.slice(0, 120)}..."`);

    let opName = '';
    try {
      const res = await axios.post(
        endpoint,
        {
          instances: [instancePayload],
          parameters,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          timeout: 45000,
        }
      );
      opName = res.data?.name;
      if (!opName) throw new Error('No operation name returned from predictLongRunning.');
      console.log(`[GoogleVeo] Operation started: ${opName}`);
    } catch (err: any) {
      // Fallback: If I2V fails, retry as text-to-video
      console.warn(`[GoogleVeo] I2V failed (${err.response?.data?.error?.message || err.message}). Retrying as Text-to-Video...`);
      const fallbackRes = await axios.post(
        endpoint,
        {
          instances: [{ prompt: fullPrompt }],
          parameters,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          timeout: 45000,
        }
      );
      opName = fallbackRes.data?.name;
      if (!opName) throw new Error('Fallback predictLongRunning failed.');
    }

    const startTime = Date.now();
    let videoBase64 = '';

    while (Date.now() - startTime < 360000) {
      await new Promise(r => setTimeout(r, 10000));
      const currentToken = await this.getAccessToken();
      const pollRes = await axios.post(
        fetchEndpoint,
        { operationName: opName },
        {
          headers: {
            Authorization: `Bearer ${currentToken}`,
            'Content-Type': 'application/json',
          },
          timeout: 20000,
        }
      );

      const isDone = pollRes.data?.done;
      console.log(`[GoogleVeo] Scene ${req.sceneIndex + 1} status: ${isDone ? 'DONE' : 'GENERATING'} (${Math.round((Date.now() - startTime) / 1000)}s)...`);

      if (isDone) {
        if (pollRes.data?.error) {
          throw new Error(`[GoogleVeo] Generation error: ${pollRes.data.error.message || JSON.stringify(pollRes.data.error)}`);
        }
        const vid = pollRes.data?.response?.videos?.[0];
        if (vid?.bytesBase64Encoded) {
          videoBase64 = vid.bytesBase64Encoded;
          // Verify stream integrity by checking payload existence
          if (videoBase64.length < 1000) throw new Error('[GoogleVeo] Truncated video stream received.');
          break;
        } else {
          throw new Error(`[GoogleVeo] Video response received without bytesBase64Encoded: ${JSON.stringify(pollRes.data?.response || {})}`);
        }
      }
    }

    if (!videoBase64) {
      throw new Error(`[GoogleVeo] Timed out waiting for Scene ${req.sceneIndex + 1} video generation.`);
    }

    const localPath = path.join(outputDir, `veo_sc_${req.sceneIndex}_${Date.now()}.mp4`);
    fs.writeFileSync(localPath, Buffer.from(videoBase64, 'base64'));

    return {
      providerName: this.name,
      videoUrl: localPath,
      localPath,
      durationSec: req.durationSec,
      estimatedCostUsd: 0.15,
    };
  }
}

// ---------------------------------------------------------
// 6. Provider Registry & Orchestrator
// ---------------------------------------------------------
export class AIVideoProviderRegistry {
  private providers: AIVideoProvider[];

  constructor() {
    this.providers = [
      new GoogleVeoVideoProvider(),
      new ReplicateVideoProvider(),
      new LumaVideoProvider(),
      new FalVideoProvider(),
      new KlingVideoProvider(),
    ];
  }

  public getAvailableProviders(): AIVideoProvider[] {
    return this.providers.filter(p => p.isConfigured());
  }

  public getPrimaryProvider(): AIVideoProvider | null {
    const available = this.getAvailableProviders();
    return available.length > 0 ? available[0] : null;
  }

  /**
   * Produces finished footage for one narrated scene: real AI motion covering exactly `req.durationSec`.
   * Scenes longer than one clip become up to 3 shots; each later shot starts from the previous shot's
   * last frame (image-to-video providers) so the cut is seamless. Tries providers in order.
   */
  public async generateSceneFootage(req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult> {
    const available = this.getAvailableProviders();
    if (available.length === 0) return this.generateWithFallback(req, outputDir); // throws the setup guide

    const errors: string[] = [];
    for (const provider of available) {
      try {
        console.log(`[VideoProviderRegistry] Attempting generation via ${provider.name} for Scene ${req.sceneIndex + 1}...`);
        return await this.footageFrom(provider, req, outputDir);
      } catch (err: any) {
        console.error(`[VideoProviderRegistry] CRITICAL: Footage via ${provider.name} failed for Scene ${req.sceneIndex + 1}: ${err.message}`);
        console.error(err.stack);
        errors.push(`${provider.name}: ${err.message}`);
      }
    }
    throw new Error(`All configured AI video providers failed for Scene ${req.sceneIndex + 1}:\n${errors.join('\n')}`);
  }

  private async footageFrom(provider: AIVideoProvider, req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult> {
    const shotList = (req.shotPrompts || []).filter(p => p.trim()).slice(0, MAX_SHOTS_PER_SCENE);
    const shots = shotList.length > 0
      ? shotList.length
      : Math.min(MAX_SHOTS_PER_SCENE, Math.max(1, Math.ceil(req.durationSec / provider.maxClipSec - 0.1)));
    const shotDur = req.durationSec / shots;
    const shotPaths: string[] = [];
    const tempFiles: string[] = [];
    let cost = 0;

    try {
      for (let k = 0; k < shots; k++) {
        let anchor = req.anchorKeyframePath;
        // A shot list cuts between distinct framings; only a single long take continues from the last frame
        if (k > 0 && shotList.length === 0) {
          anchor = extractLastFrame(shotPaths[k - 1], `${shotPaths[k - 1]}.last.jpg`);
          tempFiles.push(anchor);
        }
        console.log(`[VideoProviderRegistry] Scene ${req.sceneIndex + 1} shot ${k + 1}/${shots} (${shotDur.toFixed(1)}s) via ${provider.name}...`);
        const res = await provider.generateSceneVideo(
          {
            ...req,
            durationSec: shotDur,
            anchorKeyframePath: anchor,
            prompt: shotList.length > 0
              ? shotList[k]
              : k === 0 ? req.prompt : `${req.prompt}. Continuation: the same shot continues seamlessly from the previous moment, same characters, lighting and camera direction`,
          },
          outputDir
        );
        shotPaths.push(res.localPath);
        cost += res.estimatedCostUsd;
      }

      const out = path.join(outputDir, `footage_sc_${req.sceneIndex}_${Date.now()}.mp4`);
      fitFootageToDuration(shotPaths, req.durationSec, out, req.aspectRatio);
      let ambiencePath: string | undefined;
      if (req.generateAudio) {
        ambiencePath = path.join(outputDir, `ambience_sc_${req.sceneIndex}_${Date.now()}.wav`);
        const withSound = buildSceneAmbience(shotPaths, req.durationSec, ambiencePath);
        if (withSound < shotPaths.length) {
          console.warn(`[VideoProviderRegistry] Scene ${req.sceneIndex + 1}: ${shotPaths.length - withSound}/${shotPaths.length} shots came back without sound; those stretches are silent.`);
        }
      }
      return { providerName: provider.name, videoUrl: out, localPath: out, durationSec: req.durationSec, estimatedCostUsd: cost, ambiencePath };
    } finally {
      [...shotPaths, ...tempFiles].forEach(f => {
        try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
      });
    }
  }

  /**
   * Generates scene video by attempting configured providers sequentially with fallback.
   * If all fail or no provider is configured, throws error (refuses to silently fall back to slides).
   */
  public async generateWithFallback(req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult> {
    const available = this.getAvailableProviders();

    if (available.length === 0) {
      throw new Error(`
🚨 NO AI VIDEO GENERATION PROVIDER CONFIGURED!
In accordance with system mandates, programmatic canvas/scripted drawing is disabled.
Every scene must be 100% generated by an AI video model.

Please configure at least ONE AI Video Provider in your environment or GitHub Secrets:
1. REPLICATE_API_TOKEN (Recommended for Wan2.1 14B / Minimax video-01 / Kling)
   Sign up: https://replicate.com
2. LUMA_API_KEY (Luma Dream Machine Ray API)
   Sign up: https://lumalabs.ai
3. FAL_KEY (Fal.ai Wan2.1 / Minimax / Kling)
   Sign up: https://fal.ai
4. KLING_ACCESS_KEY & KLING_SECRET_KEY (Kling AI API)
   Sign up: https://klingai.com

Once configured, the agent will send all character, scene, camera, and dialogue details in the prompt to generate the complete video with AI!
`);
    }

    const errors: string[] = [];

    for (const provider of available) {
      try {
        console.log(`[VideoProviderRegistry] Attempting generation with provider: ${provider.name}...`);
        const result = await provider.generateSceneVideo(req, outputDir);
        return result;
      } catch (err: any) {
        console.warn(`[VideoProviderRegistry] Provider ${provider.name} failed: ${err.message}`);
        errors.push(`${provider.name}: ${err.message}`);
      }
    }

    throw new Error(`All configured AI video providers failed for Scene ${req.sceneIndex + 1}:\n${errors.join('\n')}`);
  }
}
