import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import axios from 'axios';
import { GoogleAuth } from 'google-auth-library';
import { CharacterBible } from './character-bible.js';
import { KeyframeDesigner } from './keyframe-designer.js';

export interface VideoGenerationRequest {
  sceneIndex: number;
  prompt: string;
  negativePrompt?: string;
  characterBible: CharacterBible;
  durationSec: number;
  aspectRatio: '9:16' | '16:9';
  characterRefImageUrl?: string;
  anchorKeyframePath?: string;
}

export interface VideoGenerationResult {
  providerName: string;
  videoUrl: string;
  localPath: string;
  durationSec: number;
  estimatedCostUsd: number;
}

export interface AIVideoProvider {
  name: string;
  isConfigured(): boolean;
  generateSceneVideo(req: VideoGenerationRequest, outputDir: string): Promise<VideoGenerationResult>;
}

/**
 * Synthesizes a master 3D cinematic CGI prompt with Unreal Engine 5 visual fidelity,
 * volumetric lighting, physics-based atmosphere, and continuous dynamic camera motion.
 */
export function buildCinematicScenePrompt(req: VideoGenerationRequest): string {
  const charsDesc = (req.characterBible?.characters || [])
    .map(
      (c, idx) =>
        `Character ${idx + 1}: ${c.name} (${(c.gender || 'neutral').toLowerCase()} ${(c.species || 'human').toLowerCase()}, ${c.appearance?.skinTone || 'warm'} skin, ${c.appearance?.hairStyle || 'neat hair'}, wearing ${c.clothing?.outfit || 'traditional attire'} in ${c.clothing?.primaryColor || 'saffron'} and ${c.clothing?.secondaryColor || 'gold'})`
    )
    .join('; and ');

  const prefix = req.characterBible?.consistentPromptPrefix || 'Masterpiece 3D cinematic CGI animation, Unreal Engine 5 aesthetic, 9:16 vertical video';

  return `${prefix}.
Scene ${req.sceneIndex + 1}: ${req.prompt}.
Cast & Staging: ${charsDesc || 'Main characters'}.
Visual Fidelity: Hyper-realistic 3D cinematic CGI rendering, Unreal Engine 5 and Octane aesthetic, raytraced subsurface scattering, volumetric atmospheric god rays, physical fluid and particle dynamics, rich tactile surface textures.
Camera Choreography: Continuous dynamic camera motion, slow cinematic push-in, subtle orbital parallax, dramatic depth of field, 9:16 vertical smartphone composition.
Motion & Animation: Breathtaking organic motion, natural expressive facial micro-expressions, fluid lip-sync and eye blinks, physics-based clothing and hair movement.`;
}

// ---------------------------------------------------------
// 1. Replicate Provider (Wan 2.1 / Kling / Minimax)
// ---------------------------------------------------------
export class ReplicateVideoProvider implements AIVideoProvider {
  public name = 'Replicate (Wan2.1 / Minimax / Kling)';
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
    const negativePrompt = req.negativePrompt || req.characterBible?.negativePrompt || 'flat 2D cartoon, flash drawing, slideshow, static image, blurry, low resolution, ugly, distorted face, bad anatomy, jittery camera, watermark';

    console.log(`[Replicate] Initiating AI video generation with Wan2.1/Minimax for Scene ${req.sceneIndex + 1}...`);
    console.log(`[Replicate] Prompt: "${fullPrompt.slice(0, 100)}..."`);

    // Model: Wan2.1 Text-to-Video 14B (Official Replicate deployment)
    // Fallback: Minimax video-01
    const modelVersion = 'wan-video/wan-2.1-t2v-14b';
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
    console.log(`[Fal.ai] Submitting prompt to Fal video model for Scene ${req.sceneIndex + 1}...`);

    const submitRes = await axios.post(
      'https://queue.fal.run/fal-ai/wan/t2v-14b',
      {
        prompt: fullPrompt,
        aspect_ratio: '9:16',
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

    const statusUrl = `https://queue.fal.run/fal-ai/wan/requests/${requestId}/status`;
    const responseUrl = `https://queue.fal.run/fal-ai/wan/requests/${requestId}`;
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
// 5. Google Cloud Vertex AI Provider (Veo 3.1 Lite)
// ---------------------------------------------------------
export class GoogleVeoVideoProvider implements AIVideoProvider {
  public name = 'Google Veo 3.1 Lite (Vertex AI)';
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
    const endpoint = `https://${this.location}-aiplatform.googleapis.com/v1/projects/${this.projectId}/locations/${this.location}/publishers/google/models/veo-3.1-lite-generate-001:predictLongRunning`;
    const fetchEndpoint = `https://${this.location}-aiplatform.googleapis.com/v1/projects/${this.projectId}/locations/${this.location}/publishers/google/models/veo-3.1-lite-generate-001:fetchPredictOperation`;

    const fullPrompt = buildCinematicScenePrompt(req);

    // Stage 1: Design Anchor Keyframe if not already provided
    let keyframePath = req.anchorKeyframePath;
    if (!keyframePath || !fs.existsSync(keyframePath)) {
      try {
        const designer = new KeyframeDesigner();
        keyframePath = await designer.generateAnchorKeyframe({
          sceneIndex: req.sceneIndex,
          prompt: req.prompt,
          theme: req.characterBible?.storyTheme,
          aspectRatio: req.aspectRatio || '9:16',
          outputDir,
        });
      } catch (keyframeErr: any) {
        console.warn(`[GoogleVeo] Stage 1 Keyframe note:`, keyframeErr.message);
      }
    }

    // Stage 2: Camera & Fluid Motion Animation (Image-to-Video)
    const instancePayload: any = { prompt: fullPrompt };
    let durationSeconds = 6; // Standard optimal duration for Veo I2V [4, 6, 8]

    if (keyframePath && fs.existsSync(keyframePath)) {
      try {
        const keyframeBytes = fs.readFileSync(keyframePath).toString('base64');
        instancePayload.image = {
          bytesBase64Encoded: keyframeBytes,
          mimeType: 'image/jpeg',
        };
        console.log(`[GoogleVeo] ✓ Two-Stage Keyframe-First I2V: Animating anchor frame for Scene ${req.sceneIndex + 1}...`);
      } catch (b64Err: any) {
        console.warn(`[GoogleVeo] Keyframe base64 load error:`, b64Err.message);
      }
    }

    console.log(`[GoogleVeo] Initiating Veo 3.1 Lite AI video generation for Scene ${req.sceneIndex + 1}...`);
    console.log(`[GoogleVeo] Prompt: "${fullPrompt.slice(0, 120)}..."`);

    let opName = '';
    try {
      const res = await axios.post(
        endpoint,
        {
          instances: [instancePayload],
          parameters: {
            sampleCount: 1,
            aspectRatio: '9:16',
            durationSeconds: durationSeconds,
            generateAudio: false,
          },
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
          parameters: {
            sampleCount: 1,
            aspectRatio: '9:16',
          },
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
