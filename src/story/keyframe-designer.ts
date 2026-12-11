import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import { execSync } from 'child_process';

export interface KeyframeDesignRequest {
  sceneIndex: number;
  prompt: string;
  theme?: string;
  aspectRatio?: '9:16' | '16:9';
  outputDir: string;
}

export class KeyframeDesigner {
  /**
   * Generates a high-fidelity 3D CGI anchor keyframe image (Stage 1 of the Keyframe-First pipeline).
   */
  public async generateAnchorKeyframe(req: KeyframeDesignRequest): Promise<string> {
    const outputDir = req.outputDir;
    fs.mkdirSync(outputDir, { recursive: true });

    const keyframePath = path.join(outputDir, `keyframe_sc_${req.sceneIndex}_${Date.now()}.jpg`);
    const isPortrait = req.aspectRatio !== '16:9';
    const width = isPortrait ? 1080 : 1920;
    const height = isPortrait ? 1920 : 1080;

    // Prompt arrives fully styled from buildKeyframePrompt (style, cast, orientation, length cap)
    const enhancedPrompt = req.prompt;
    const imageModel = process.env.KEYFRAME_IMAGE_MODEL || 'flux';

    console.log(`[KeyframeDesigner] Designing Stage 1 Anchor Keyframe for Scene ${req.sceneIndex + 1}...`);
    console.log(`[KeyframeDesigner] Prompt: "${enhancedPrompt.slice(0, 100)}..."`);

    // 1. Try Pollinations image model (FLUX by default)
    try {
      const encodedPrompt = encodeURIComponent(enhancedPrompt);
      const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${width}&height=${height}&model=${imageModel}&nologo=true`;
      
      const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 25000,
        headers: {
          'User-Agent': 'InstaAgent-Reelsmith/1.0',
        },
      });

      if (res.data && res.data.length > 5000) {
        fs.writeFileSync(keyframePath, res.data);
        console.log(`[KeyframeDesigner] ✓ Anchor Keyframe generated via FLUX.1: ${keyframePath} (${(res.data.length / 1024).toFixed(1)} KB)`);
        return keyframePath;
      }
    } catch (err: any) {
      console.warn(`[KeyframeDesigner] Primary FLUX.1 generation note:`, err.message);
    }

    // No procedural fallback: animating a flat gradient looks like a slideshow; the caller falls back to text-to-video
    throw new Error('Keyframe image generation failed; use text-to-video instead.');
  }
}
