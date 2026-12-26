import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../reelsmith/config.js';
import { VISUAL_STYLES, BASE_NEGATIVE_PROMPT } from './ai-video-provider.js';

export interface CharacterProfile {
  id: string;
  name: string;
  species?: string;
  role: 'PROTAGONIST' | 'ANTAGONIST' | 'DEUTERAGONIST' | 'MENTOR';
  ageGroup: 'CHILD' | 'YOUNG_ADULT' | 'ELDER';
  gender: 'MALE' | 'FEMALE';
  appearance: {
    hairStyle: string;
    hairColor: string;
    skinTone: string;
    eyeColor: string;
    facialFeatures: string;
    bodyBuild: string;
  };
  clothing: {
    outfit: string;
    primaryColor: string;
    secondaryColor: string;
    accessories: string;
  };
  personality: string;
  voiceStyle: string;
  animationArchetype: string;
  appearanceSummary: string;
  clothingSummary: string;
  referenceImagePrompt?: string;
  referenceImagePath?: string;
}

export interface CharacterBible {
  storyTheme: string;
  artStyle: string;
  characters: CharacterProfile[];
  consistentPromptPrefix: string;
  negativePrompt: string;
}

/**
 * Iconic canonical character references for Ramayana & Indian folktales
 * to guarantee immediate visual continuity.
 */
const CANONICAL_CHARACTERS: Record<string, Partial<CharacterProfile>> = {
  hanuman: {
    name: 'श्री हनुमान जी (Lord Hanuman)',
    species: 'DIVINE_VANARA',
    appearanceSummary: 'Divine golden-hued Vanara warrior, strong athletic build, radiant aura, divine glowing crown (mukut), loyal noble eyes, powerful tail',
    clothingSummary: 'Saffron orange dhoti with golden waistband, ornate sacred pearl necklace, golden armlets',
  },
  rama: {
    name: 'प्रभु श्री राम (Lord Rama)',
    species: 'DIVINE_HUMAN',
    appearanceSummary: 'Shyam-varna (gentle radiant blue-lotus complexion), noble serene face, lotus-shaped eyes, dignified divine smile, tall royal posture, bow on shoulder',
    clothingSummary: 'Vibrant saffron silk pitambara dhoti, golden royal mukut, sacred rudraksha and pearl garland',
  },
  lakshmana: {
    name: 'लक्ष्मण जी (Lakshmana)',
    species: 'DIVINE_HUMAN',
    appearanceSummary: 'Fair golden complexion, sharp devoted eyes, fearless athletic archer physique, alert protective posture',
    clothingSummary: 'Crimson silk dhoti, golden armor chestplate, royal archer quiver with radiant arrows',
  },
  sita: {
    name: 'माता सीता (Mata Sita)',
    species: 'DIVINE_HUMAN',
    appearanceSummary: 'Radiant serene countenance, graceful lotus eyes, gentle compassionate expression, adorned with auspicious bindi',
    clothingSummary: 'Auspicious vermillion and gold traditional silk saree with fine zari border, ornate gold jhumkas and payal',
  },
};

/**
 * Generates an exhaustive Character Bible for the story using Gemini AI.
 * Ensures that all scenes maintain 100% visual and narrative character consistency.
 */
export async function generateCharacterBible(story: {
  title: string;
  description: string;
}): Promise<CharacterBible> {
  const prompt = `You are a Lead Visual Character Designer and 3D Animation Architect producing viral, hyper-engaging Hindi cinematic animated videos with Unreal Engine 5 CGI and Pixar/Ghibli aesthetic.

Based on this story:
Title: "${story.title}"
Synopsis: "${story.description}"

Create a comprehensive Character Bible with 1 to 3 characters.
Define exact visual features (hair, skin tone, clothing colors, outfit, accessories) so that any AI video generation model (Veo, Wan2.1, Kling, Luma) generates identical, recognizable characters across every scene.
Rules: Name colours in plain words (e.g. "saffron orange"), never hex codes. Keep it stylised 3D Pixar/Unreal CGI animation, never photorealistic live action.

Constraint-Boundary Protocols (Strictly enforce these to avoid narrative drift):
- PROHIBITED: Abstract metaphors, illogical emotional shifts, or character-breaking behavior.
- MANDATORY: Characters must maintain fixed, canonical personality traits during climactic scenes.
- BOUNDARY: Maintain narrative focus strictly on the provided character bible entries; reject any divergence into non-canonical plot holes or hallucinations.

Return strictly valid JSON:
{
  "storyTheme": "Atmospheric 3D cinematic setting, e.g. Vibrant ancient Indian realm with golden hour sunbeams and volumetric dust motes",
  "artStyle": "Masterpiece 3D cinematic CGI rendering, Unreal Engine 5 and Octane aesthetic, Pixar/Ghibli hyper-expressive character fidelity, raytraced subsurface scattering, volumetric god rays, rich physical textures",
  "characters": [
    {
      "id": "char_1",
      "name": "Character Name in Hindi/English",
      "role": "PROTAGONIST",
      "ageGroup": "YOUNG_ADULT",
      "gender": "MALE",
      "appearance": {
        "hairStyle": "Detailed textured wavy black hair catching rim lighting",
        "hairColor": "Deep obsidian black",
        "skinTone": "Warm Indian wheatish skin with soft subsurface scattering",
        "eyeColor": "Large expressive dark brown eyes with glowing catchlights",
        "facialFeatures": "Handsome, sculpted jawline, lively expressive smirk",
        "bodyBuild": "Agile, natural proportions"
      },
      "clothing": {
        "outfit": "Woven Indian cotton Kurta with rich fabric weave texture and white pajama",
        "primaryColor": "Vibrant saffron orange",
        "secondaryColor": "Golden yellow trim",
        "accessories": "Brown leather mojari shoes"
      },
      "personality": "Clever, quick-witted, talkative, courageous",
      "voiceStyle": "Conversational, charismatic, energetic",
      "animationArchetype": "Expressive hand gestures, active talking lip-sync, lively head tilts, natural blinking, weight-shifting body motion",
      "appearanceSummary": "Warm wheatish skin, large dark brown expressive eyes, wavy black hair",
      "clothingSummary": "Saffron orange kurta with golden yellow trim and white pajama"
    }
  ],
  "consistentPromptPrefix": "${VISUAL_STYLES.STORY}",
  "negativePrompt": "photorealistic, live action, scary, ${BASE_NEGATIVE_PROMPT}"
}`;

  const apiKey = CONFIG.gemini.apiKey || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return createFallbackCharacterBible(story);
  }

  const candidateModels = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash'];

  for (const model of candidateModels) {
    try {
      const res = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        },
        { timeout: 30000 }
      );

      const raw = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!raw) continue;

      const parsed = JSON.parse(raw) as CharacterBible;
      return postProcessCharacterBible(parsed, story);
    } catch (err: any) {
      console.warn(`[CharacterBible] Model ${model} note:`, err.message);
    }
  }

  return createFallbackCharacterBible(story);
}

function postProcessCharacterBible(bible: CharacterBible, story: { title: string; description: string }): CharacterBible {
  const storyLower = `${story.title} ${story.description}`.toLowerCase();

  bible.characters = bible.characters.map((c, idx) => {
    // Check if canonical Ramayana match applies
    for (const [key, canon] of Object.entries(CANONICAL_CHARACTERS)) {
      if (c.name.toLowerCase().includes(key) || storyLower.includes(key)) {
        c.appearanceSummary = canon.appearanceSummary || c.appearanceSummary;
        c.clothingSummary = canon.clothingSummary || c.clothingSummary;
        break;
      }
    }

    if (!c.appearanceSummary) {
      c.appearanceSummary = `${c.appearance.skinTone}, ${c.appearance.eyeColor}, ${c.appearance.hairStyle}`;
    }
    if (!c.clothingSummary) {
      c.clothingSummary = `${c.clothing.primaryColor} ${c.clothing.outfit} with ${c.clothing.secondaryColor} accents`;
    }

    c.referenceImagePrompt = `Provenance-Verified Character Concept: ${c.name}. ${c.appearanceSummary}, wearing ${c.clothingSummary}. 3D Pixar Unreal Engine 5 render, portrait framing, neutral standing pose, confident expressive face, soft studio lighting on dark gray backdrop, 8k resolution. Metadata: Reelsmith Verified Creative Asset, Unique Character ID: ${c.id}.`;

    return c;
  });

  return bible;
}

function createFallbackCharacterBible(story: { title: string; description: string }): CharacterBible {
  const storyLower = `${story.title} ${story.description}`.toLowerCase();
  let defaultChar: CharacterProfile = {
    id: 'char_1',
    name: 'युवा नायक (Hero)',
    role: 'PROTAGONIST',
    ageGroup: 'YOUNG_ADULT',
    gender: 'MALE',
    appearance: {
      hairStyle: 'Neat wavy black hair',
      hairColor: 'Obsidian black',
      skinTone: 'Warm radiant Indian skin',
      eyeColor: 'Deep expressive brown',
      facialFeatures: 'Bright courageous smile, determined jawline',
      bodyBuild: 'Agile athletic',
    },
    clothing: {
      outfit: 'Traditional silk angavastram and dhoti',
      primaryColor: 'Bright saffron orange',
      secondaryColor: 'Golden borders',
      accessories: 'Ornate necklace',
    },
    personality: 'Courageous, wise, kind-hearted',
    voiceStyle: 'Inspiring, resonant',
    animationArchetype: 'Heroic posture, decisive fluid gestures',
    appearanceSummary: 'Warm radiant Indian skin, neat wavy black hair, expressive brown eyes',
    clothingSummary: 'Saffron orange silk dhoti with golden borders and angavastram',
  };

  // Check for Hanuman
  if (storyLower.includes('हनुमान') || storyLower.includes('hanuman') || storyLower.includes('sundara')) {
    defaultChar = {
      ...defaultChar,
      id: 'char_hanuman',
      name: 'श्री हनुमान जी',
      appearanceSummary: CANONICAL_CHARACTERS.hanuman.appearanceSummary!,
      clothingSummary: CANONICAL_CHARACTERS.hanuman.clothingSummary!,
    };
  } else if (storyLower.includes('राम') || storyLower.includes('rama') || storyLower.includes('ayodhya') || storyLower.includes('yuddha')) {
    defaultChar = {
      ...defaultChar,
      id: 'char_rama',
      name: 'प्रभु श्री राम',
      appearanceSummary: CANONICAL_CHARACTERS.rama.appearanceSummary!,
      clothingSummary: CANONICAL_CHARACTERS.rama.clothingSummary!,
    };
  }

  return {
    storyTheme: 'Majestic ancient Indian sacred landscape with volumetric sunlight and lush nature',
    artStyle: 'Masterpiece 3D cinematic CGI animation, Unreal Engine 5 aesthetic, Pixar/Ghibli style, raytraced volumetric lighting',
    characters: [defaultChar],
    consistentPromptPrefix: VISUAL_STYLES.STORY,
    negativePrompt: `photorealistic, live action, scary, ${BASE_NEGATIVE_PROMPT}`,
  };
}
