import axios from 'axios';
import { CONFIG } from '../config.js';
import { VISUAL_STYLES, sanitizePromptForSafety } from '../../story/ai-video-provider.js';
import { MysteryTopic, MysteryScript, MysteryScene } from './types.js';

export class MysteryScriptwriter {
  /**
   * Formulates a high-retention 45-60 second Hindi mystery documentary script and scene plan.
   */
  public async writeScript(topic: MysteryTopic): Promise<MysteryScript> {
    console.log(`[MysteryScriptwriter] ✍️ Crafting 8-part documentary narration for: "${topic.title}"...`);

    const prompt = `You are a World-Class Hindi Documentary Writer and Voice Director for "MysteryVerse Hindi" (like National Geographic or Discovery in premium Hindi).

Craft an authentic, deeply suspenseful, and intellectually satisfying 45-60 second Hindi documentary reel script for the topic:
Topic: "${topic.title}"
Category: ${topic.category}
Headline: "${topic.headline}"
Verified Facts: ${JSON.stringify(topic.factCheck.verifiedFacts)}
Scientific Theories: ${JSON.stringify(topic.factCheck.scientificTheories)}
Historical Interpretations: ${JSON.stringify(topic.factCheck.historicalInterpretations)}
Common Myths/Claims: ${JSON.stringify(topic.factCheck.unverifiedClaims)}

MANDATORY 8-PART NARRATIVE STRUCTURE:
1. Powerful Opening Hook (First 2-3 seconds): Provocative question or mind-bending paradox that stops the scroll dead.
2. Mystery Introduction: Set the central enigma vividly.
3. Context & Background: Date, location, or discovery context.
4. Key Facts & Anomalies: 2-3 astonishing factual details with measurable numbers or observations.
5. Suspense Development: The hurdle or why this baffled scientists/historians for decades.
6. Scientific or Historical Explanation: What current evidence, physics, or research reveals (no supernatural hoaxes).
7. Satisfying Conclusion: The mind-expanding takeaway or realization.
8. Natural CTA: Engaging question prompting thoughtful comments.

LANGUAGE & VOICE DIRECTIVES:
- Pure, natural, conversational Indian Hindi (शुद्ध और स्वाभाविक हिंदी).
- Word count: 120-150 spoken Hindi words (pacing: ~135 WPM = ~45-55 seconds duration).
- Tone: Mysterious, cinematic, intelligent, and authoritative (like a premier investigative journalist).
- NEVER use artificial clickbait cliffhangers like "आगे क्या हुआ जानने के लिए लाइक करें". Provide a real, satisfying answer!
- No English words in the spoken script (e.g. use 'अंतरिक्ष' instead of 'space', 'वैज्ञानिक' instead of 'scientists', 'खोज' instead of 'discovery').

SCENE-BY-SCENE AI VIDEO SPEC (DYNAMIC 4-5 SCENES):
- Break the narration into 4 to 5 distinct visual scenes.
- Each visualPrompt must be an English description of what the camera sees: subject, action, setting, lighting, camera movement.
- Aesthetic: ${VISUAL_STYLES.MYSTERY}
- Strict 9:16 vertical ratio. NO on-screen text, NO logos, NO weapons, NO gore/blood.

Return STRICT JSON:
{
  "headline": "${topic.headline}",
  "hook": "First 2-3s spoken Hindi sentence",
  "mysteryIntro": "Hindi intro",
  "contextBackground": "Hindi context",
  "interestingFacts": ["Fact 1 in Hindi", "Fact 2 in Hindi"],
  "suspenseDevelopment": "Hindi suspense paragraph",
  "scientificOrHistoricalExplanation": "Hindi scientific explanation",
  "satisfyingConclusion": "Hindi conclusion",
  "callToAction": "Hindi CTA question",
  "fullNarration": "The complete, continuous, beautifully flowing spoken script combining all parts ready for Edge TTS (120-150 words)",
  "targetDurationSec": 50,
  "scenes": [
    {
      "sceneIndex": 0,
      "title": "Scene 1: The Cosmic Enigma",
      "spokenHindiPart": "Exact sentence spoken during this scene",
      "visualPrompt": "Detailed 3D cinematic prompt describing opening establishing visual, slow dynamic push-in, volumetric lighting",
      "durationSec": 10
    }
  ]
}`;

    const res = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.gemini.model}:generateContent?key=${CONFIG.gemini.apiKey}`,
      {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.7,
        },
      },
      { timeout: 90000 }
    );

    const raw = res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(raw);

    const scenes: MysteryScene[] = (parsed.scenes || []).map((s: any, idx: number) => ({
      sceneIndex: idx,
      title: s.title || `Scene ${idx + 1}`,
      spokenHindiPart: s.spokenHindiPart || '',
      visualPrompt: sanitizePromptForSafety(s.visualPrompt || ''),
      durationSec: Math.max(5, Number(s.durationSec) || 10),
    }));

    const script: MysteryScript = {
      topicId: topic.id,
      headline: parsed.headline || topic.headline,
      category: topic.category,
      hook: parsed.hook || '',
      mysteryIntro: parsed.mysteryIntro || '',
      contextBackground: parsed.contextBackground || '',
      interestingFacts: parsed.interestingFacts || [],
      suspenseDevelopment: parsed.suspenseDevelopment || '',
      scientificOrHistoricalExplanation: parsed.scientificOrHistoricalExplanation || '',
      satisfyingConclusion: parsed.satisfyingConclusion || '',
      callToAction: parsed.callToAction || '',
      fullNarration: parsed.fullNarration || `${parsed.hook} ${parsed.mysteryIntro} ${parsed.suspenseDevelopment} ${parsed.scientificOrHistoricalExplanation} ${parsed.satisfyingConclusion} ${parsed.callToAction}`,
      scenes,
      targetDurationSec: Math.max(45, Math.min(65, Number(parsed.targetDurationSec) || 50)),
    };

    console.log(`[MysteryScriptwriter] ✓ Script generated! Words: ${script.fullNarration.split(/\s+/).length}, Scenes: ${script.scenes.length}, Target: ${script.targetDurationSec}s`);
    return script;
  }
}
