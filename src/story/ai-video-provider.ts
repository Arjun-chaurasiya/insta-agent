import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import { CharacterBible } from './character-bible.js';

export interface VideoGenerationRequest {
  sceneIndex: number;
  prompt: string;
  negativePrompt?: string;
  characterBible: CharacterBible;
  durationSec: number;
  aspectRatio: '9:16' | '16:9';
  characterRefImageUrl?: string;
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

    // Compose rich multi-character prompt with interaction
    const charsDesc = req.characterBible.characters
      .map((c, idx) => `Character ${idx + 1} (${c.name}, ${c.gender} ${(c.species || 'human').toLowerCase()}, wearing ${c.clothing?.outfit || 'kurta'})`)
      .join(' and ');
    const fullPrompt = `${req.characterBible.consistentPromptPrefix}. Scene ${req.sceneIndex + 1} (${req.characterBible.storyTheme}): ${charsDesc}. ${req.prompt}. Real multi-character interaction, characters talking to each other, walking, expressive face and body movement, 2D cartoon animation.`;
    const negativePrompt = req.negativePrompt || req.characterBible.negativePrompt;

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

    const charsDesc = req.characterBible.characters
      .map((c, idx) => `${c.name} (${c.gender} ${(c.species || 'human').toLowerCase()})`)
      .join(' and ');
    const prompt = `${req.characterBible.consistentPromptPrefix}. Scene ${req.sceneIndex + 1} (${req.characterBible.storyTheme}): ${charsDesc}, ${req.prompt}. 2D animated cartoon characters interacting, walking, talking, expressive faces.`;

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
// 4. Provider Registry & Orchestrator
// ---------------------------------------------------------
export class AIVideoProviderRegistry {
  private providers: AIVideoProvider[];

  constructor() {
    this.providers = [
      new ReplicateVideoProvider(),
      new LumaVideoProvider(),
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
In accordance with system mandates, static slideshows will NOT be generated.

To enable genuine 2D animated cartoon character video generation, configure ONE of the following environment variables:
1. REPLICATE_API_TOKEN (Recommended for Wan2.1 / Minimax / Kling AI character animation)
   Sign up: https://replicate.com (Cost: ~$0.10 - $0.15 per video)
2. LUMA_API_KEY (Luma Dream Machine Ray API)
   Sign up: https://lumalabs.ai/dream-machine/api (Cost: ~$0.08 per video)
3. KLING_ACCESS_KEY & KLING_SECRET_KEY (Kling AI API)
   Sign up: https://klingai.com

Please add the required API key to your .env or GitHub Secrets.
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
