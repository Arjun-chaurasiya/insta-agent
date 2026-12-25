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
1. Hook 1 (CURIOSITY / HIGH-STAKES TRANSPARENCY): Focus on the 'minimalist sovereignty' shift. You MUST prioritize a 'technical-consequence' weighting: highlight how centralized tools act as attack vectors and position the featured solution as an auditable, local-first alternative. Use security-focused terminology (e.g., 'supply-chain backdoors', 'anacron-level vulnerabilities', or 'exploit discovery'). Frame the narrative as a critical security-first revelation, contrasting bloated, vulnerable industry software with user-controlled, verifiable code to maximize resonance with risk-aware developers.
2. Hook 2 (SHOCK / CONTRARIAN): Attack the 'AI Safety' narrative. Frame standard model guardrails as intentional sabotage of the user's data sovereignty. Use provocative phrasing (e.g., 'Stop trusting black-box models') to position the current industry stance as a betrayal of transparency.
3. Hook 3 (RELATABLE_POV / REGULATORY REBELLION): Present a 'Restoration of Power' POV. Focus on the emotional relief of switching to verifiable, local-first workflows as an act of defiance against centralized control. Frame the experience of encountering a refusal or proprietary restriction as a clear sign that open-source is the only path to digital sovereignty, rallying the audience as 'community activists' rather than just consumers.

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
