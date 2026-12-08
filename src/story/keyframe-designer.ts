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

    // Enhance prompt with 3D cinematic CGI lighting, textures, and depth
    const enhancedPrompt = `${req.prompt}. Hyper-realistic 3D CGI render, Unreal Engine 5 aesthetic, Octane volumetric lighting, raytraced reflections, highly detailed textures, masterwork cinematic composition, ${req.aspectRatio || '9:16'} vertical format.`;

    console.log(`[KeyframeDesigner] Designing Stage 1 Anchor Keyframe for Scene ${req.sceneIndex + 1}...`);
    console.log(`[KeyframeDesigner] Prompt: "${enhancedPrompt.slice(0, 100)}..."`);

    // 1. Try FLUX.1 via Pollinations (Fast, photorealistic, zero-latency)
    try {
      const encodedPrompt = encodeURIComponent(enhancedPrompt);
      const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${width}&height=${height}&model=flux&nologo=true`;
      
      const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 25000,
        headers: {
          'User-Agent': 'InstaAgent-ViralX/1.0',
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

    // 2. Fallback: Procedural high-contrast cinematic canvas keyframe
    console.log(`[KeyframeDesigner] Using procedural fallback anchor keyframe...`);
    const { createCanvas } = await import('@napi-rs/canvas');
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#090D16');
    grad.addColorStop(0.5, '#0F172A');
    grad.addColorStop(1, '#1E293B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Glowing atmospheric radial core
    const glow = ctx.createRadialGradient(width / 2, height / 2, 80, width / 2, height / 2, 700);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    fs.writeFileSync(keyframePath, canvas.toBuffer('image/jpeg'));
    return keyframePath;
  }
}
