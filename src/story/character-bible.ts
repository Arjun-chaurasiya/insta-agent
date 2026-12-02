import axios from 'axios';
import { CONFIG } from '../viralx/config.js';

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
}

export interface CharacterBible {
  storyTheme: string;
  artStyle: string;
  characters: CharacterProfile[];
  consistentPromptPrefix: string;
  negativePrompt: string;
}

/**
 * Generates an exhaustive Character Bible for the story using Gemini AI.
 * Ensures that all scenes maintain 100% visual and narrative character consistency.
 */
export async function generateCharacterBible(story: {
  title: string;
  description: string;
}): Promise<CharacterBible> {
  const prompt = `You are a Lead Character Designer and Animation Director at an elite 2D animation studio producing viral Hindi animated series (like 'Chalaak Bhai').

Based on this story:
Title: "${story.title}"
Synopsis: "${story.description}"

Create a comprehensive Character Bible with 1 to 2 main characters.
Define exact visual features (hair, skin tone, clothing colors, outfit, accessories) so that any AI video generation model (Wan2.1, Kling, Minimax, Luma) will generate consistent, recognizable characters across all scenes.

Return strictly valid JSON:
{
  "storyTheme": "Descriptive setting, e.g. Vibrant Indian rural countryside with mud huts and lush green fields",
  "artStyle": "High-quality 2D Indian cartoon animation style, clean ink outlines, vibrant colors, Pixar-inspired expressive facial animation",
  "characters": [
    {
      "id": "char_1",
      "name": "Character Name in Hindi/English",
      "role": "PROTAGONIST",
      "ageGroup": "YOUNG_ADULT",
      "gender": "MALE",
      "appearance": {
        "hairStyle": "Thick wavy black hair with sideburns",
        "hairColor": "Deep black",
        "skinTone": "Warm Indian wheatish skin",
        "eyeColor": "Dark brown expressive anime eyes",
        "facialFeatures": "Handsome, sharp jawline, playful smirk",
        "bodyBuild": "Slim and agile"
      },
      "clothing": {
        "outfit": "Traditional Indian cotton Kurta with embroidered collar and white pajama",
        "primaryColor": "Saffron orange",
        "secondaryColor": "Golden yellow",
        "accessories": "Brown leather mojari shoes"
      },
      "personality": "Clever, quick-witted, talkative",
      "voiceStyle": "Conversational, charismatic, energetic",
      "animationArchetype": "Expressive hand gestures, active talking lip-sync, lively head tilts, natural blinking"
    }
  ],
  "consistentPromptPrefix": "Masterpiece 2D Indian cartoon animation, consistent character design, vibrant village scenery, 9:16 vertical video",
  "negativePrompt": "photorealistic, 3d render, live action, slideshow, static image, blurry, ugly, disfigured, text, watermark, bad anatomy"
}`;

  if (!CONFIG.gemini.apiKey) {
    return createFallbackCharacterBible(story);
  }

  try {
    const res = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.gemini.model}:generateContent?key=${CONFIG.gemini.apiKey}`,
      {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      },
      { timeout: 20000 }
    );

    const parsed = JSON.parse(res.data?.candidates?.[0]?.content?.parts?.[0]?.text);
    return parsed as CharacterBible;
  } catch (err: any) {
    console.warn('[CharacterBible] Gemini API note, using structured fallback:', err.message);
    return createFallbackCharacterBible(story);
  }
}

function createFallbackCharacterBible(story: { title: string; description: string }): CharacterBible {
  return {
    storyTheme: 'Authentic Indian rural village with banyan trees, clay chulha stove, and open green fields',
    artStyle: 'High-quality 2D Indian cartoon animation, Pixar/Disney aesthetic, clean outlines, rich saturated colors',
    characters: [
      {
        id: 'char_1',
        name: 'राजू (Raju)',
        role: 'PROTAGONIST',
        ageGroup: 'YOUNG_ADULT',
        gender: 'MALE',
        appearance: {
          hairStyle: 'Neat parted black hair',
          hairColor: 'Jet black',
          skinTone: 'Warm wheatish Indian tone',
          eyeColor: 'Dark brown',
          facialFeatures: 'Bright curious eyes, cheerful smile',
          bodyBuild: 'Athletic, youthful',
        },
        clothing: {
          outfit: 'Traditional Indian cotton Kurta with buttons and white pajama',
          primaryColor: 'Bright saffron orange',
          secondaryColor: 'Gold',
          accessories: 'Cloth waistband',
        },
        personality: 'Kind, enthusiastic, hardworking',
        voiceStyle: 'Clear Hindi, expressive, natural cadence',
        animationArchetype: 'Active walking, speaking lip movements, eye blinks, emotional facial expressions',
      },
    ],
    consistentPromptPrefix: `Masterpiece 2D Indian cartoon animation, ${story.title}, vibrant colors, consistent character`,
    negativePrompt: 'photorealistic, live action, static slide, 3d render, blurry, distorted face, bad anatomy',
  };
}
