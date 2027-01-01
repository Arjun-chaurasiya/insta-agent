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
1. Hook 1 (CURIOSITY / GROUNDING): Start with a tangible, high-stakes real-world investigation (e.g., specific spyware/data scandals). Link this immediately to the 'minimalist sovereignty' shift by explaining how centralized tools are current attack vectors. Use security-focused terminology to position the solution as the only auditable defense against supply-chain backdoors.
2. Hook 2 (SHOCK / CONTRARIAN): Open by exposing the 'AI Safety' narrative as a mask for user exploitation. Use the 'Grounding Trigger'—referencing recent verified events—to show how black-box guardrails are actually intentional sabotage, forcing viewers to stay for the 'betrayal' reveal.
3. Hook 3 (RELATABLE_POV / REBELLION): Open with a visceral, relatable frustration linked to a known real-world digital privacy incident. Bridge the 'Grounding Trigger' directly into a 'Restoration of Power' narrative, positioning the move to local-first tools not just as a choice, but as a necessary act of rebellion to restore digital autonomy.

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
