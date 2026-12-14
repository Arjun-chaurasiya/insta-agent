import { callGeminiJson } from './gemini-json.js';
import { VISUAL_STYLES, sanitizePromptForSafety } from '../../story/ai-video-provider.js';
import { MysteryTopic, MysteryScript, MysteryScene } from './types.js';

/** ~135 spoken words per minute: 115 words is about 51 seconds of narration. */
export const MAX_NARRATION_WORDS = 120;
const TARGET_NARRATION_WORDS = 105;
const CONDENSE_ATTEMPTS = 3;
export const MYSTERY_EMOTIONS = ['rahasya', 'aashcharya', 'dar', 'prerna', 'dukh', 'khushi', 'prem'];

export function countWords(text: string): number {
  return text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
}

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
- Word count: STRICTLY 100-115 spoken Hindi words in total across all scenes. The voice speaks about 135 words per minute, so more words will not fit the 50-second reel.
- Tone: Mysterious, cinematic, intelligent, and authoritative (like a premier investigative journalist).
- NEVER use artificial clickbait cliffhangers like "आगे क्या हुआ जानने के लिए लाइक करें". Provide a real, satisfying answer!
- No English words in the spoken script (e.g. use 'अंतरिक्ष' instead of 'space', 'वैज्ञानिक' instead of 'scientists', 'खोज' instead of 'discovery').

SCENE-BY-SCENE AI VIDEO SPEC (DYNAMIC 4-5 SCENES):
- Break the narration into 4 to 5 distinct visual scenes. Each scene's spokenHindiPart is the exact narration spoken over that scene; joined in order they form the whole narration.
- shots: every scene is cut from 2 or 3 DIFFERENT camera shots, like a real documentary edit (each shot is about 4-6 seconds). Vary the framing inside a scene: an establishing wide shot, then a medium shot, then an extreme close-up of a telling detail. Never repeat the same framing twice in a row across the reel.
- Each shot is one English paragraph of 35-60 words, written like a cinematographer's shot description, in this order: framing and lens, the subject, its specific physical action (a verb we can see: "a comet's ice tail splits apart", "sand pours through a cracked stone doorway", "a radio dish slowly turns toward the sky"), the camera movement, the light and atmosphere, and one environmental motion (drifting dust, flickering firelight, rolling fog). Name real, concrete things rather than abstractions: show a scientist's hand adjusting a telescope, not "science"; show the actual object or place being discussed.
- The first shot of scene 1 is the hook: the most visually striking moment of the whole story.
- Shots must be photoreal live-action documentary footage. Never describe text, diagrams, maps with labels, interfaces, logos or recognisable real people.
- visualPrompt: a one-line summary of the scene's look (used only as a fallback).
- emotion: the feeling of the narration in that scene, one of: rahasya (mystery), aashcharya (wonder/surprise), dar (fear/tension), prerna (inspiration), dukh (sadness), khushi (joy), prem (tenderness).
- onScreenText: a short Hindi on-screen fact for the scene, 2 to 5 words, ideally a striking number or name (e.g. "25 करोड़ प्रकाश वर्ष").
- soundDesign: English description of ambient sound effects that match the visuals (e.g. "deep cosmic rumble, faint radio static, low wind"). Never speech, voices, singing or music.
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
      "spokenHindiPart": "Exact Hindi narration spoken during this scene",
      "visualPrompt": "A lone probe drifting into an empty black void",
      "shots": [
        "Extreme wide shot, 24mm: a tiny metallic space probe drifts into an endless black void, its solar panels catching a thin rim of blue light; the camera slowly pulls back to reveal how empty the darkness is; faint dust glitters past the lens.",
        "Medium shot, 50mm: the probe's antenna dish rotates searchingly, small thrusters puffing white vapour; the camera orbits it slowly; cold starlight flickers across its gold foil skin.",
        "Extreme close-up, macro lens: a red indicator light on the probe blinks steadily while frost crystals creep across its instrument panel; the camera pushes in until the light fills the frame."
      ],
      "emotion": "rahasya",
      "onScreenText": "25 करोड़ प्रकाश वर्ष",
      "soundDesign": "deep low cosmic drone, faint radio static",
      "durationSec": 10
    }
  ]
}`;

    const raw = (await callGeminiJson(prompt, 0.7, 90000)) || '{}';
    const parsed = JSON.parse(raw);

    const scenes: MysteryScene[] = (parsed.scenes || []).map((s: any, idx: number) => ({
      sceneIndex: idx,
      title: s.title || `Scene ${idx + 1}`,
      spokenHindiPart: s.spokenHindiPart || '',
      visualPrompt: sanitizePromptForSafety(s.visualPrompt || ''),
      shotPrompts: (Array.isArray(s.shots) ? s.shots : [])
        .filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
        .slice(0, 3)
        .map((x: string) => sanitizePromptForSafety(x.trim())),
      durationSec: Math.max(5, Number(s.durationSec) || 10),
      emotion: MYSTERY_EMOTIONS.includes(s.emotion) ? s.emotion : 'rahasya',
      onScreenText: String(s.onScreenText || '').trim(),
      soundDesign: String(s.soundDesign || '').trim(),
    })).filter((s: MysteryScene) => s.spokenHindiPart.trim().length > 0);
    for (const sc of scenes) if (sc.shotPrompts.length === 0 && sc.visualPrompt) sc.shotPrompts = [sc.visualPrompt];
    if (scenes.length === 0) throw new Error('[MysteryScriptwriter] Script has no narrated scenes.');

    await this.enforceWordBudget(scenes);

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
      // Built from the scene lines so every spoken word belongs to exactly one scene
      fullNarration: scenes.map(s => s.spokenHindiPart.trim()).join(' '),
      scenes,
      targetDurationSec: Math.max(45, Math.min(65, Number(parsed.targetDurationSec) || 50)),
    };

    console.log(`[MysteryScriptwriter] ✓ Script generated! Words: ${countWords(script.fullNarration)}, Scenes: ${script.scenes.length}, Target: ${script.targetDurationSec}s`);
    return script;
  }

  /** Gemini often overshoots the word count; condense once so the narration fits the reel. */
  private async enforceWordBudget(scenes: MysteryScene[]): Promise<void> {
    let total = countWords(scenes.map(s => s.spokenHindiPart).join(' '));
    // Gemini undershoots a cut by 10-20%, so each retry asks for a tighter target
    for (let attempt = 0; attempt < CONDENSE_ATTEMPTS && total > MAX_NARRATION_WORDS; attempt++) {
      const target = TARGET_NARRATION_WORDS - attempt * 12;
      console.log(`[MysteryScriptwriter] Narration has ${total} words (max ${MAX_NARRATION_WORDS}); condensing to ${target} (attempt ${attempt + 1}/${CONDENSE_ATTEMPTS})...`);
      const condensePrompt = `Shorten this Hindi documentary narration to at most ${target} words in total. Cut whole clauses, not just single words. Keep the same number of parts, the same order, the key facts, the suspense and pure natural Hindi. Each part stays the narration for its own scene.
Return STRICT JSON: {"parts": ["part 1", "part 2", ...]} with exactly ${scenes.length} parts.

PARTS:
${JSON.stringify(scenes.map(s => s.spokenHindiPart))}`;
      const parts: unknown = JSON.parse((await callGeminiJson(condensePrompt, 0.4, 60000)) || '{}').parts;
      if (!Array.isArray(parts) || parts.length !== scenes.length || parts.some(p => typeof p !== 'string' || !p.trim())) {
        console.warn('[MysteryScriptwriter] Condensing returned an invalid part list; retrying.');
        continue;
      }
      parts.forEach((p, i) => { scenes[i].spokenHindiPart = (p as string).trim(); });
      total = countWords(parts.join(' '));
    }
    if (total > MAX_NARRATION_WORDS) {
      throw new Error(`[MysteryScriptwriter] Narration still ${total} words after ${CONDENSE_ATTEMPTS} condense attempts (max ${MAX_NARRATION_WORDS}).`);
    }
    console.log(`[MysteryScriptwriter] ✓ Narration is ${total} words.`);
  }

}
