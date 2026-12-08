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
  const prompt = `You are a Lead Visual Director and Animation Architect producing viral, hyper-engaging Hindi cinematic animated videos with the visual fidelity of Unreal Engine 5 CGI and Pixar/Ghibli aesthetic.

Based on this story:
Title: "${story.title}"
Synopsis: "${story.description}"

Create a comprehensive Character Bible with 1 to 2 main characters.
Define exact visual features (hair, skin tone, clothing colors, outfit, accessories) and cinematic rendering aesthetic so that any AI video generation model (Wan2.1, Kling, Minimax, Luma, Veo) generates consistent, breathtaking characters and cinematic environments across all scenes.

Return strictly valid JSON:
{
  "storyTheme": "Atmospheric 3D cinematic setting, e.g. Vibrant Indian countryside with golden hour sunbeams, rich mud textures, and volumetric dust motes",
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
      "animationArchetype": "Expressive hand gestures, active talking lip-sync, lively head tilts, natural blinking, weight-shifting body motion"
    }
  ],
  "consistentPromptPrefix": "Masterpiece 3D cinematic CGI animation, Unreal Engine 5 render, volumetric lighting, raytraced depth, continuous dynamic camera motion, 9:16 vertical full-screen video, 4K hyper-detailed",
  "negativePrompt": "flat 2D cartoon, flash drawing, slideshow, static image, blurry, low resolution, ugly, disfigured, distorted face, bad anatomy, jittery shaky camera, text, watermark"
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
    storyTheme: 'Authentic 3D cinematic Indian environment with volumetric sunlight, lush flora, and physical depth',
    artStyle: 'Masterpiece 3D cinematic CGI animation, Unreal Engine 5 aesthetic, Pixar/Ghibli style, raytraced volumetric lighting',
    characters: [
      {
        id: 'char_1',
        name: 'राजू (Raju)',
        role: 'PROTAGONIST',
        ageGroup: 'YOUNG_ADULT',
        gender: 'MALE',
        appearance: {
          hairStyle: 'Textured parted black hair with natural rim light highlights',
          hairColor: 'Jet black',
          skinTone: 'Warm wheatish Indian tone with realistic subsurface scattering',
          eyeColor: 'Dark brown with crisp eye catchlights',
          facialFeatures: 'Bright curious eyes, cheerful warm smile, detailed 3D facial expressions',
          bodyBuild: 'Athletic, youthful',
        },
        clothing: {
          outfit: 'Textured Indian cotton Kurta with fine woven seams and pajama',
          primaryColor: 'Bright saffron orange',
          secondaryColor: 'Warm gold',
          accessories: 'Cloth waistband',
        },
        personality: 'Kind, enthusiastic, hardworking, clever',
        voiceStyle: 'Clear Hindi, expressive, natural cadence',
        animationArchetype: 'Active walking, speaking lip movements, eye blinks, emotional facial expressions, dynamic posture shifts',
      },
    ],
    consistentPromptPrefix: `Masterpiece 3D cinematic CGI animation, Unreal Engine 5 render, ${story.title}, volumetric lighting, continuous dynamic camera motion, 9:16 vertical video`,
    negativePrompt: 'flat 2D cartoon, flash drawing, static slide, blurry, low resolution, distorted face, bad anatomy, jittery camera, watermark',
  };
}
