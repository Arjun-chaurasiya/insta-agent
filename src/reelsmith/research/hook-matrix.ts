import axios from 'axios';
import { CONFIG } from '../config.js';

export interface HookVariant {
  type: 'CURIOSITY' | 'SHOCK' | 'RELATABLE_POV';
  hookText: string;
  predictedRetentionScore: number; // 0 to 100
  whyItHooks: string;
}

export interface ViralHookMatrix {
  topic: string;
  recommendedBestHook: HookVariant;
  allVariants: HookVariant[];
}

export async function generateHookMatrix(topic: string, summary: string): Promise<ViralHookMatrix> {
  const prompt = `You are a viral growth strategist for short-form video (Instagram Reels / YouTube Shorts).
Create 3 high-impact competing opening hook variations for this story:
Topic: "${topic}"
Summary: "${summary}"

Requirements:
1. Hook 1 (PRIVACY_BREACH_EXPOSURE): Lead with a 'Surveillance-Exposure' frame. Reveal a specific, verifiable tech vulnerability or data-leaking mechanism (e.g., "This hidden iOS process is tracking your camera access even when it's off..."). This creates high-shareability through alarm and 'active protection' intent.
2. Hook 2 (SHOCK / CONTRARIAN): Bold pattern interrupt that challenges common wisdom by exposing a systemic failure in current industry standards (e.g., "Why the 'secure' default settings on your device are actually a trap.").
3. Hook 3 (CONFLICT_RESOLUTION): Focus on digital sovereignty; show how a specific, technical bypass or tool allows the user to regain control and cut out the invasive 'bloat' of modern tech platforms.

Return strictly valid JSON:
{
  "variants": [
    {
      "type": "CURIOSITY",
      "hookText": "...",
      "predictedRetentionScore": 88,
      "whyItHooks": "..."
    },
    {
      "type": "SHOCK",
      "hookText": "...",
      "predictedRetentionScore": 92,
      "whyItHooks": "..."
    },
    {
      "type": "RELATABLE_POV",
      "hookText": "...",
      "predictedRetentionScore": 85,
      "whyItHooks": "..."
    }
  ]
}`;

  try {
    const res = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.gemini.model}:generateContent?key=${CONFIG.gemini.apiKey}`,
      {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      },
      { timeout: 10000 }
    );

    const parsed = JSON.parse(res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    const variants: HookVariant[] = Array.isArray(parsed.variants) ? parsed.variants : [];

    variants.sort((a, b) => b.predictedRetentionScore - a.predictedRetentionScore);
    const best = variants[0] || {
      type: 'CURIOSITY',
      hookText: `What nobody tells you about ${topic}...`,
      predictedRetentionScore: 88,
      whyItHooks: 'Creates strong open loop',
    };

    return {
      topic,
      recommendedBestHook: best,
      allVariants: variants,
    };
  } catch (err: any) {
    return {
      topic,
      recommendedBestHook: {
        type: 'CURIOSITY',
        hookText: `Stop scrolling: This changes everything we knew about ${topic}.`,
        predictedRetentionScore: 85,
        whyItHooks: 'Urgent pattern interrupt',
      },
      allVariants: [
        {
          type: 'CURIOSITY',
          hookText: `Stop scrolling: This changes everything we knew about ${topic}.`,
          predictedRetentionScore: 85,
          whyItHooks: 'Urgent pattern interrupt',
        },
        {
          type: 'SHOCK',
          hookText: `Why everyone is completely wrong about ${topic}...`,
          predictedRetentionScore: 82,
          whyItHooks: 'Contrarian claim',
        },
        {
          type: 'RELATABLE_POV',
          hookText: `POV: You just tested ${topic} during your office commute.`,
          predictedRetentionScore: 80,
          whyItHooks: 'Relatable scenario',
        },
      ],
    };
  }
}
