import axios from 'axios';
import { CONFIG } from '../config.js';

export interface HookEvaluation {
  hookScore: number; // 0 to 100
  retentionPrediction: 'HIGH' | 'MEDIUM' | 'LOW';
  strengths: string[];
  weaknesses: string[];
  suggestedAlternativeHooks: string[];
}

export async function evaluateContentHook(caption: string, headline?: string): Promise<HookEvaluation> {
  const contentToAnalyze = headline ? `Headline: "${headline}"\nCaption: "${caption}"` : `Caption: "${caption}"`;

  const prompt = `You are a viral social media retention expert with 25+ years analyzing Instagram Reels, TikToks, and YouTube Shorts.
Analyze the following opening hook & caption, factoring in rapid technical disruption themes, developer relatable pain points, and critical vulnerability news. Integrate a 'Contrarian-Framing' layer: prioritize identifying 'generational mistakes' (e.g., architectural or policy failures) to drive polarized engagement. For vulnerability-based content, prioritize 'Personal Security Audit' framing and ensure the 'Mistake' trigger word is evaluated for impact on remediation-step watch-time. Factor in FOMO, self-preservation, and 'Negative Framing' psychological triggers to maximize curiosity and stopping power:
${contentToAnalyze}

Evaluate:
1. Hook strength (0-100) based on curiosity gap, emotional punch, technical disruption triggers, and stopping power in the first 1-3 seconds.
2. Estimated viewer retention (HIGH, MEDIUM, LOW).
3. 2 key strengths.
4. 2 weaknesses / improvement points.
5. 3 superior, viral alternative hooks (Curiosity Hook, Contrarian Hook, Relatable POV Hook).

Return strictly valid JSON:
{
  "hookScore": 85,
  "retentionPrediction": "HIGH",
  "strengths": ["...", "..."],
  "weaknesses": ["...", "..."],
  "suggestedAlternativeHooks": [
    "Curiosity: ...",
    "Contrarian: ...",
    "Relatable POV: ..."
  ]
}`;

  try {
    const res = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.gemini.model}:generateContent?key=${CONFIG.gemini.apiKey}`,
      {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      },
      { timeout: 15000 }
    );

    const text = res.data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('No evaluation received from Gemini');

    return JSON.parse(text) as HookEvaluation;
  } catch (error: any) {
    console.error('Error evaluating hook with Gemini:', error.message);
    return {
      hookScore: 70,
      retentionPrediction: 'MEDIUM',
      strengths: ['Direct communication', 'Relevant topic'],
      weaknesses: ['Could build stronger anticipation', 'Opening line is standard'],
      suggestedAlternativeHooks: [
        'Curiosity: You will not believe what happened next...',
        'Contrarian: Everything you were told about this is backwards.',
        'Relatable POV: POV: You just discovered this life-changing trick.',
      ],
    };
  }
}
