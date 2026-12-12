import axios from 'axios';
import { CharacterBible } from './character-bible.js';

export type NarrativeBeat = 'HOOK_ESTABLISHING' | 'RISING_CONFLICT' | 'CLIMAX_TURNING_POINT' | 'RESOLUTION_AND_MORAL';

export interface SceneCharacterDirection {
  characterId: string;
  name: string;
  screenPosition: 'LEFT' | 'CENTER' | 'RIGHT' | 'EXTREME_LEFT' | 'EXTREME_RIGHT';
  initialState: string;
  observableAction: string; // Must be concrete physical motion!
  secondaryAction?: string;
  facialExpression: string;
  emotionalState: string;
  gazeTarget: string;
  isSpeaking: boolean;
}

export interface CinematicSceneSpec {
  sceneId: string;
  sceneNumber: number;
  narrativeBeat: NarrativeBeat;
  plannedDurationSec: number;
  
  // Environment & Atmosphere
  locationName: string;
  environmentDescription: string;
  timeOfDay: string;
  lightingConditions: string;
  backgroundMovement: string; // Trees swaying, water flowing, dust particles, embers

  // Camera & Cinematography
  cameraFraming: 'CLOSE_UP' | 'MEDIUM_SHOT' | 'TWO_SHOT' | 'WIDE_ESTABLISHING' | 'LOW_ANGLE_HERO' | 'DYNAMIC_TRACKING';
  cameraMovement: string; // Slow dynamic push-in, low tracking lateral pan, high crane descent
  
  // Characters & Observable Physics
  characters: SceneCharacterDirection[];
  primaryPhysicalAction: string; // Exact physical movement unfolding on screen!
  visualStartEndStates: {
    startState: string;
    endState: string;
  };

  // Audio & Spoken Content (strictly synchronized)
  spokenHindiNarration: string;
  characterDialogue?: string;
  suggestedSfx: string[];

  // Compiled Prompts for Image-to-Video & Keyframes
  keyframeAnchorPrompt: string;
  videoMotionPrompt: string;
  negativePrompt: string;
}

export interface CinematicProductionPlan {
  storyTitle: string;
  hindiTitle: string;
  synopsis: string;
  moralLesson: string;
  scenes: CinematicSceneSpec[];
  totalEstimatedDurationSec: number;
}

export class CinematicSceneDirector {
  private apiKey: string;
  private candidateModels = [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-3-flash-preview',
    'gemini-2.5-flash',
  ];

  constructor(apiKey?: string) {
    this.apiKey = apiKey || process.env.GEMINI_API_KEY || '';
  }

  public async planProduction(
    story: { title: string; description: string; text?: string },
    characterBible: CharacterBible
  ): Promise<CinematicProductionPlan> {
    return this.directStory(story, characterBible);
  }

  /**
   * Plans the entire story into an audio-video co-directed 4-scene cinematic master plan.
   * Every scene guarantees 1:1 semantic synchronization between the spoken Hindi sentence
   * and the observable physical action depicted on screen.
   */
  public async directStory(
    story: { title: string; description: string; text?: string },
    characterBible: CharacterBible
  ): Promise<CinematicProductionPlan> {
    console.log(`[Cinematic Director] 🎬 Developing co-directed cinematic master plan for "${story.title}"...`);

    const castSummary = characterBible.characters.map(c => 
      `- ${c.name} (ID: "${c.id}"): ${c.ageGroup} ${c.gender} ${c.species}, ${c.appearanceSummary}, Clothing: ${c.clothingSummary}`
    ).join('\n');

    const prompt = `You are an Academy Award-winning Animation Film Director, Unreal Engine 5 Cinematographer, and Senior Narrative Specialist directing a cinematic 3D animated reel in 100% pure Hindi.

STORY SOURCE:
Title: "${story.title}"
Content / Synopsis: "${story.description} ${story.text || ''}"

OFFICIAL CAST CHARACTER BIBLE:
${castSummary}

CRITICAL HINDI-FIRST STORYTELLING & PRODUCTION MANDATES:
1. PURE HINDI LANGUAGE ONLY (हिन्दी प्रथम):
   - All titles, spoken narration, character dialogues, and morals MUST be in natural, fluent Hindi (Devanagari script).
   - Zero English words, zero Hinglish, and no mechanical literal translations. Use rich, conversational Hindi spoken like a professionally narrated animated film.
   - Use proper punctuation (पूर्णविराम '।', अल्पविराम ',') to control natural breathing and dramatic pauses.
2. 8 OFFICIAL HINDI EMOTIONAL VOICE DIRECTIONS:
   - For each scene's characters and narration, set "emotionalState" to one of the 8 canonical Hindi emotions:
     • khushi (खुशी): उत्साहित और जीवंत
     • dukh (दुख): धीमी और भावुक
     • dar (डर): घबराहट और हल्की कांपती
     • gussa (गुस्सा): मजबूत और तीखी
     • rahasya (रहस्य): धीमी और रहस्यमयी
     • aashcharya (आश्चर्य): अचानक भावनात्मक प्रतिक्रिया
     • prem (प्रेम): कोमल और भावपूर्ण
     • prerna (प्रेरणा): आत्मविश्वास से भरी दमदार
3. 4-SCENE COMPLETE CO-DIRECTED STRUCTURE:
   - Scene 1: HOOK_ESTABLISHING (0-7s) -> Immediate hook, visual intrigue & character introduction (Emotion: rahasya or khushi).
   - Scene 2: RISING_CONFLICT (7-15s) -> The unexpected dilemma, challenge, or emotional dialogue (Emotion: dar or gussa).
   - Scene 3: CLIMAX_TURNING_POINT (15-23s) -> Dynamic physical action, courageous effort, clever breakthrough (Emotion: aashcharya or prerna).
   - Scene 4: RESOLUTION_AND_MORAL (23-32s) -> Complete resolution, moral payoff ("सीख: ...") and audience engagement question in pure Hindi! ZERO cliffhangers!

Return STRICT JSON adhering to this schema:
{
  "storyTitle": "${story.title}",
  "hindiTitle": "आकर्षक एवं प्रेरणादायक हिंदी शीर्षक",
  "synopsis": "शुद्ध हिंदी में एक वाक्य का कहानी सारांश",
  "moralLesson": "सीख: कहानी की मुख्य सीख और जीवन का मूल्य",
  "engagementQuestion": "आपकी इस बारे में क्या राय है? कमेंट में जरूर बताएं!",
  "totalEstimatedDurationSec": 30,
  "scenes": [
    {
      "sceneId": "sc_1",
      "sceneNumber": 1,
      "narrativeBeat": "HOOK_ESTABLISHING",
      "plannedDurationSec": 7,
      "locationName": "स्थान का नाम",
      "environmentDescription": "Rich environmental description with volumetric light",
      "timeOfDay": "MORNING | AFTERNOON | SUNSET | NIGHT",
      "lightingConditions": "Cinematic volumetric god-rays, warm golden hour rim lighting",
      "backgroundMovement": "Gentle river ripples, swaying peepal leaves, distant birds gliding",
      "cameraFraming": "WIDE_ESTABLISHING | MEDIUM_SHOT | TWO_SHOT | CLOSE_UP | LOW_ANGLE_HERO | DYNAMIC_TRACKING",
      "cameraMovement": "Slow tracking push-in with subtle orbital parallax",
      "characters": [
        {
          "characterId": "ID from cast",
          "name": "पात्र का नाम",
          "screenPosition": "LEFT | CENTER | RIGHT",
          "initialState": "Standing near the banyan roots",
          "observableAction": "Actively bending down to inspect glistening golden footprints in the soil",
          "facialExpression": "Curious, wide-eyed wonder",
          "emotionalState": "rahasya",
          "gazeTarget": "Ground footprints",
          "isSpeaking": true
        }
      ],
      "primaryPhysicalAction": "Detailed physical motion happening continuously across the scene",
      "visualStartEndStates": {
        "startState": "Character enters frame from left looking down",
        "endState": "Character kneels, picking up a clue as dust floats in sunlight"
      },
      "spokenHindiNarration": "शुद्ध, स्वाभाविक और भावपूर्ण हिंदी में 12-20 शब्दों का संवाद जो इसी दृश्य की क्रिया को बयान करे।",
      "characterDialogue": "पात्र का हिंदी संवाद (यदि कोई हो)",
      "suggestedSfx": ["gentle_wind.mp3", "footstep_grass.mp3"],
      "keyframeAnchorPrompt": "Stage 1 Anchor Keyframe prompt for Flux: Ultra-detailed photorealistic 3D Pixar/Unreal Engine 5 style vertical 9:16 render...",
      "videoMotionPrompt": "Stage 2 Video Motion prompt for Veo: Dynamic cinematic animation showing [specific character] [exact physical action] while [camera movement]...",
      "negativePrompt": "blurry, static, 2D illustration, text, watermark, deformed limbs, slideshow, frozen frame"
    }
  ]
}`;

    for (const model of this.candidateModels) {
      try {
        console.log(`[Cinematic Director] Querying ${model} for scene-by-scene production spec...`);
        const res = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.apiKey}`,
          {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          },
          { timeout: 60000 }
        );

        const raw = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!raw) continue;

        const parsed: CinematicProductionPlan = JSON.parse(raw);
        if (parsed.scenes && parsed.scenes.length >= 4) {
          console.log(`[Cinematic Director] ✓ Successfully created master production plan with ${parsed.scenes.length} co-directed scenes!`);
          return this.sanitizeProductionPlan(parsed, characterBible);
        }
      } catch (err: any) {
        console.warn(`[Cinematic Director] Model ${model} planning note:`, err.message);
      }
    }

    console.warn(`[Cinematic Director] Falling back to structured heuristic scene director.`);
    return this.buildHeuristicProductionPlan(story, characterBible);
  }

  /**
   * Sanitizes and enriches the production plan to ensure prompts adhere strictly to 9:16 vertical 3D CGI guidelines.
   */
  private sanitizeProductionPlan(plan: CinematicProductionPlan, bible: CharacterBible): CinematicProductionPlan {
    plan.scenes = plan.scenes.slice(0, 4).map((sc, idx) => {
      // Ensure scene numbers are 1..4
      sc.sceneNumber = idx + 1;
      sc.sceneId = `scene_${idx + 1}`;

      // Enhance prompt with character bible visual anchors if missing
      const charDetails = sc.characters.map(c => {
        const found = bible.characters.find(b => b.id === c.characterId || b.name.toLowerCase() === c.name.toLowerCase());
        return found ? `${found.name} (${found.appearanceSummary}, wearing ${found.clothingSummary})` : c.name;
      }).join(' and ');

      if (!sc.videoMotionPrompt || sc.videoMotionPrompt.length < 50) {
        sc.videoMotionPrompt = `9:16 vertical cinematic 3D animation, Unreal Engine 5 aesthetic. In a ${sc.locationName} with ${sc.lightingConditions}. ${charDetails}. Main Action: ${sc.primaryPhysicalAction}. Camera: ${sc.cameraMovement}. Authentic physical movement, fluid secondary cloth and hair motion. No text, no watermark.`;
      }

      if (!sc.keyframeAnchorPrompt || sc.keyframeAnchorPrompt.length < 50) {
        sc.keyframeAnchorPrompt = `Masterpiece 3D CGI still frame, 9:16 vertical portrait aspect ratio. ${charDetails} in ${sc.locationName}. Volumetric lighting, 8k resolution, Pixar and Unreal Engine 5 render aesthetic. ${sc.visualStartEndStates.startState}.`;
      }

      sc.negativePrompt = sc.negativePrompt || 'blurry, static, 2D illustration, text, watermark, deformed limbs, slideshow, frozen frame, cartoonish, low resolution';

      return sc;
    });

    return plan;
  }

  /**
   * Heuristic fallback ensuring a robust plan even if Gemini API has intermittent connectivity.
   */
  private buildHeuristicProductionPlan(
    story: { title: string; description: string },
    characterBible: CharacterBible
  ): CinematicProductionPlan {
    const mainChar = characterBible.characters[0] || {
      id: 'char_main',
      name: 'बालक',
      appearanceSummary: 'Bright expressive Indian child',
      clothingSummary: 'Traditional yellow dhoti and angavastram',
    };

    const beats: { beat: NarrativeBeat; label: string; action: string }[] = [
      {
        beat: 'HOOK_ESTABLISHING',
        label: 'शुरुआत और रहस्य',
        action: 'Main character steps forward cautiously, eyes wide with discovery as golden light illuminates the ancient scene.',
      },
      {
        beat: 'RISING_CONFLICT',
        label: 'बड़ी चुनौती और संकट',
        action: 'Main character faces a steep towering barrier, gesturing urgently with determined body language.',
      },
      {
        beat: 'CLIMAX_TURNING_POINT',
        label: 'साहस और समझदारी',
        action: 'Main character takes decisive action, leaping forward with grace as energy and momentum shift dramatically.',
      },
      {
        beat: 'RESOLUTION_AND_MORAL',
        label: 'सच्ची सीख और सुखद अंत',
        action: 'Peace is fully restored; the character smiles warmly and folds hands in Namaste as harmonious sunlight fills the sky.',
      },
    ];

    const scenes: CinematicSceneSpec[] = beats.map((b, i) => ({
      sceneId: `scene_${i + 1}`,
      sceneNumber: i + 1,
      narrativeBeat: b.beat,
      plannedDurationSec: 7.5,
      locationName: characterBible.storyTheme || 'Sacred Indian Realm',
      environmentDescription: 'Ancient sacred Indian landscape with majestic banyan trees and flowing crystal river',
      timeOfDay: i === 3 ? 'SUNSET' : 'MORNING',
      lightingConditions: 'Volumetric god rays and cinematic golden hour rim light',
      backgroundMovement: 'Gentle leaves drifting, sacred river water flowing smoothly',
      cameraFraming: i === 0 ? 'WIDE_ESTABLISHING' : i === 2 ? 'DYNAMIC_TRACKING' : 'TWO_SHOT',
      cameraMovement: 'Cinematic slow push-in with smooth parallax',
      characters: [
        {
          characterId: mainChar.id,
          name: mainChar.name,
          screenPosition: 'CENTER',
          initialState: 'Beginning action',
          observableAction: b.action,
          facialExpression: i === 3 ? 'Peaceful joyful smile' : 'Focused determined',
          emotionalState: i === 3 ? 'Harmonious' : 'Adventurous',
          gazeTarget: 'Ahead',
          isSpeaking: true,
        },
      ],
      primaryPhysicalAction: b.action,
      visualStartEndStates: {
        startState: 'Character begins movement',
        endState: 'Character completes dynamic movement',
      },
      spokenHindiNarration: `${story.title}: दृश्य ${i + 1} - ${b.label}।`,
      suggestedSfx: ['ambient_nature.mp3'],
      keyframeAnchorPrompt: `3D Pixar Unreal Engine 5 vertical 9:16 portrait of ${mainChar.name} (${mainChar.appearanceSummary}) in sacred Indian landscape, volumetric golden lighting.`,
      videoMotionPrompt: `Cinematic 3D animation 9:16 vertical: ${mainChar.name} ${b.action}. Smooth fluid movement, camera slow push in. No text.`,
      negativePrompt: 'blurry, static, 2D illustration, text, watermark, deformed limbs, slideshow',
    }));

    return {
      storyTitle: story.title,
      hindiTitle: story.title,
      synopsis: story.description,
      moralLesson: 'सदा धर्म और सत्य का पालन करें।',
      scenes,
      totalEstimatedDurationSec: 30,
    };
  }
}
