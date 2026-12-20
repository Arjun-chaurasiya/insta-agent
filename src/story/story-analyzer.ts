import axios from 'axios';
import { CONFIG } from '../reelsmith/config.js';

export type CharacterSpecies = 'HUMAN' | 'ANIMAL';
export type CharacterRole = 'MAIN' | 'SUPPORTING' | 'ANTAGONIST';
export type CharacterGender = 'MALE' | 'FEMALE' | 'NEUTRAL';
export type CharacterAgeGroup = 'CHILD' | 'YOUNG_ADULT' | 'ELDER' | 'ANIMAL_SMALL' | 'ANIMAL_LARGE';

export type LocationType =
  | 'INDIAN_VILLAGE'
  | 'FOREST'
  | 'SCHOOL'
  | 'HOME_INTERIOR'
  | 'RIVER_LAKE'
  | 'MOUNTAIN'
  | 'FARMLAND'
  | 'PALACE';

export type TimeOfDay = 'MORNING' | 'AFTERNOON' | 'SUNSET' | 'NIGHT';
export type ScreenPosition = 'LEFT' | 'CENTER' | 'RIGHT' | 'LEFT_CENTER' | 'RIGHT_CENTER';
export type CharacterExpression = 'HAPPY' | 'CURIOUS' | 'SCARED' | 'SURPRISED' | 'ANGRY' | 'SAD' | 'NEUTRAL';

export interface StoryCharacter {
  id: string;
  name: string;
  species: CharacterSpecies;
  role: CharacterRole;
  gender: CharacterGender;
  ageGroup: CharacterAgeGroup;
  appearance: {
    hairStyle: string;
    hairColor: string;
    skinTone: string; // or fur color
    eyeColor: string;
    bodyBuild: string;
    heightRatio: number; // 1.0 = adult human, 0.75 = child, 0.4 = small animal/pet
  };
  clothing: {
    outfit: string;
    primaryColor: string;
    secondaryColor: string;
    distinctiveFeatures: string;
  };
  personality: string;
}

export interface StoryEnvironment {
  locationId: string;
  locationType: LocationType;
  timeOfDay: TimeOfDay;
  description: string;
}

export interface CharacterSceneState {
  characterId: string;
  position: ScreenPosition;
  action: string;
  expression: CharacterExpression;
  isSpeaking: boolean;
  gazeTarget: 'TOWARDS_OTHER_CHARACTER' | 'TOWARDS_VIEWER' | 'TOWARDS_GROUND';
}

export interface PlannedScene {
  sceneNumber: number;
  headline: string;
  captionText: string;
  locationType: LocationType;
  timeOfDay: TimeOfDay;
  cameraShot:
    | 'TWO_SHOT'
    | 'MEDIUM_INTERACTION'
    | 'CLOSE_UP'
    | 'WIDE_ESTABLISHING'
    | 'THREE_SHOT'
    | 'CROSS_SECTION_CUTAWAY'
    | 'SPLIT_LEVEL_WATERLINE'
    | 'DYNAMIC_PUSH_IN'
    | 'ORBITAL_FLYOVER';
  charactersPresent: CharacterSceneState[];
  sceneAtmosphere: string;
  visualAnalogy?: string;
  cameraChoreography?: string;
}

export interface AnalyzedStoryPackage {
  title: string;
  hindiTitle: string;
  synopsis: string;
  characters: StoryCharacter[];
  environments: StoryEnvironment[];
  scenes: PlannedScene[];
  moral: string;
  ctaMessage: string;
  fullNarration: string;
  isMultiPart: boolean;
  partNumber: number;
  partLabel: string;
}

/**
 * AI Story Understanding & Scene Planning Engine.
 * Analyzes the complete story first, extracts all characters, relationships, and environments,
 * and formulates a multi-character scene plan.
 */
export class StoryAnalyzer {
  public static async analyzeAndPlanStory(story: {
    title: string;
    description: string;
    authors?: string;
  }, targetPart: number = 1): Promise<AnalyzedStoryPackage> {
    console.log(`[StoryAnalyzer] Conducting deep story understanding for "${story.title}"...`);

    const prompt = `You are a Master Visual Story Director, 3D Cinematographer, and Narrative Architect producing viral, hyper-engaging animated stories with Unreal Engine 5 visual graphics, relatable physical analogies, and dynamic 3D camera choreography (like top-tier educational and cinematic viral reels).

Your mission: Perform a deep analysis of this story before video generation, ensuring 'Technical Nostalgia' context is woven into the narrative framing.
Story:
Title: "${story.title}"
Synopsis: "${story.description}"
Author: "${story.authors || 'StoryWeaver'}"
Target Part: ${targetPart} (1 = Part 1 / Full Story, 2 = Part 2 Finale)

Analysis Requirements:
1. Technical Context Injection: Identify a historical technical foundation or legacy concept related to the story's theme (e.g., historical computing, classic engineering, foundational mechanics) and bridge it to the modern concept in the scene descriptions to provide expert-level context.
2. Identify ALL characters present in the story (1, 2, or 3+ characters: e.g. brothers, friends, boy and rabbit, mother and children, farmer and animal).
   - If story has 2 characters (e.g. Rahul and Rabbit, or Big Brother and Little Brother), DEFINE BOTH CHARACTERS.
   - If story has 3 characters, DEFINE ALL THREE.
   - For every character, define species (HUMAN or ANIMAL), heightRatio (1.0 adult, 0.75 child, 0.45 small animal), exact appearance, hair, and clothing colors.
2. Identify Story Location / Environment (INDIAN_VILLAGE, FOREST, SCHOOL, HOME_INTERIOR, RIVER_LAKE, MOUNTAIN, FARMLAND, PALACE).
3. Plan 4 sequential scenes that tell the full visual story:
   - For each scene:
     - Which characters are present in this scene.
     - Where each character is positioned (LEFT, CENTER, RIGHT, etc.). Characters talking to each other should face each other (e.g. Char 1 on LEFT, Char 2 on RIGHT).
     - Exactly ONE character speaking dialogue in this scene (isSpeaking: true), while the other character listens/reacts (isSpeaking: false).
     - Character expression (HAPPY, CURIOUS, SCARED, SURPRISED, ANGRY, SAD, NEUTRAL).
     - Concise Hindi spoken subtitle text (12-16 words max).
     - visualAnalogy: A relatable physical analogy, tangible visual metaphor, or tactile action that makes the concept/emotion instantly clear (e.g. comparing water pressure to an inverted can, or showing roots clinging to soil).
     - cameraChoreography: Continuous dynamic camera motion (e.g. "Slow cinematic push-in from wide establishing to intimate medium two-shot with subtle parallax drift", "Low-angle upward tilt capturing sunbeams filtering through leaves", or "Cross-section cutaway showing internal mechanism and outside environment simultaneously").
   - Scene 1: Introduction & Hook (characters meet or setting established, visual mystery or intrigue).
   - Scene 2: The Rising Conflict or Dialogue between characters (dilemma explained with tangible analogy).
   - Scene 3: The Climax / Clever Attempt / Emotional Turning Point (dynamic action, visual breakthrough).
   - Scene 4: Complete Story Resolution & Inspiring Moral Payoff. The challenge is fully solved, peace and happiness are restored, and the inspiring moral lesson (सच्ची सीख) is delivered. Every story must be complete and satisfying in this video.

Return strictly valid JSON:
{
  "title": "${story.title}",
  "hindiTitle": "आकर्षक हिंदी शीर्षक (max 4-5 words)",
  "synopsis": "One sentence summary",
  "isMultiPart": false,
  "partNumber": 1,
  "partLabel": "संपूर्ण कहानी / COMPLETE STORY",
  "characters": [
    {
      "id": "char_1",
      "name": "Character 1 Name (e.g. राहुल / Rahul)",
      "species": "HUMAN",
      "role": "MAIN",
      "gender": "MALE",
      "ageGroup": "CHILD",
      "appearance": {
        "hairStyle": "Short neat black hair",
        "hairColor": "black",
        "skinTone": "warm brown",
        "eyeColor": "amber brown",
        "bodyBuild": "Slim young boy",
        "heightRatio": 0.75
      },
      "clothing": {
        "outfit": "Traditional Cotton Kurta and pajama",
        "primaryColor": "saffron orange",
        "secondaryColor": "golden yellow",
        "distinctiveFeatures": "Bright curious eyes"
      },
      "personality": "Friendly, adventurous"
    },
    {
      "id": "char_2",
      "name": "Character 2 Name (e.g. खरगोश / Rabbit or छोटा भाई / Younger Brother)",
      "species": "ANIMAL",
      "role": "SUPPORTING",
      "gender": "NEUTRAL",
      "ageGroup": "ANIMAL_SMALL",
      "appearance": {
        "hairStyle": "Soft fluffy fur",
        "hairColor": "pure white",
        "skinTone": "pure white",
        "eyeColor": "deep pink",
        "bodyBuild": "Cute small bunny",
        "heightRatio": 0.45
      },
      "clothing": {
        "outfit": "Natural fur",
        "primaryColor": "pure white",
        "secondaryColor": "soft pink",
        "distinctiveFeatures": "Long animated ears with pink inside"
      },
      "personality": "Timid, nervous, grateful"
    }
  ],
  "environments": [
    {
      "locationId": "loc_1",
      "locationType": "FOREST",
      "timeOfDay": "MORNING",
      "description": "Lush green Indian forest with tall trees and sunlight rays"
    }
  ],
  "scenes": [
    {
      "sceneNumber": 1,
      "headline": "शुरुआती मुलाकात",
      "captionText": "सुंदर जंगल में राहुल घूम रहा था, तभी उसकी नज़र एक नन्हे खरगोश पर पड़ी।",
      "locationType": "FOREST",
      "timeOfDay": "MORNING",
      "cameraShot": "TWO_SHOT",
      "charactersPresent": [
        {
          "characterId": "char_1",
          "position": "LEFT",
          "action": "walks towards right and smiles",
          "expression": "CURIOUS",
          "isSpeaking": true,
          "gazeTarget": "TOWARDS_OTHER_CHARACTER"
        },
        {
          "characterId": "char_2",
          "position": "RIGHT",
          "action": "sits near tree and twitches ears",
          "expression": "SCARED",
          "isSpeaking": false,
          "gazeTarget": "TOWARDS_OTHER_CHARACTER"
        }
      ],
      "sceneAtmosphere": "Curious and peaceful"
    },
    {
      "sceneNumber": 2,
      "headline": "दोस्ती की शुरुआत",
      "captionText": "राहुल ने प्यार से पूछा, 'तुम यहाँ अकेले क्यों बैठे हो? क्या रास्ता भटक गए?'",
      "locationType": "FOREST",
      "timeOfDay": "MORNING",
      "cameraShot": "MEDIUM_INTERACTION",
      "charactersPresent": [
        {
          "characterId": "char_1",
          "position": "LEFT",
          "action": "kneels down and gestures warmly",
          "expression": "HAPPY",
          "isSpeaking": true,
          "gazeTarget": "TOWARDS_OTHER_CHARACTER"
        },
        {
          "characterId": "char_2",
          "position": "RIGHT",
          "action": "looks up attentively and nods",
          "expression": "CURIOUS",
          "isSpeaking": false,
          "gazeTarget": "TOWARDS_OTHER_CHARACTER"
        }
      ],
      "sceneAtmosphere": "Warm conversation"
    },
    {
      "sceneNumber": 3,
      "headline": "मदद का हाथ",
      "captionText": "खरगोश ने आँखों से इशारा किया कि वो अपनी माँ से बिछड़ गया है।",
      "locationType": "FOREST",
      "timeOfDay": "AFTERNOON",
      "cameraShot": "TWO_SHOT",
      "charactersPresent": [
        {
          "characterId": "char_1",
          "position": "LEFT",
          "action": "listens with care and empathy",
          "expression": "SURPRISED",
          "isSpeaking": false,
          "gazeTarget": "TOWARDS_OTHER_CHARACTER"
        },
        {
          "characterId": "char_2",
          "position": "RIGHT",
          "action": "moves ears nervously and gestures",
          "expression": "SAD",
          "isSpeaking": true,
          "gazeTarget": "TOWARDS_OTHER_CHARACTER"
        }
      ],
      "sceneAtmosphere": "Emotional dilemma"
    },
    {
      "sceneNumber": 4,
      "headline": "खुशी का मिलन",
      "captionText": "राहुल ने अपनी सूझबूझ से नन्हे खरगोश को उसकी माँ से सकुशल मिला दिया!",
      "locationType": "FOREST",
      "timeOfDay": "SUNSET",
      "cameraShot": "TWO_SHOT",
      "charactersPresent": [
        {
          "characterId": "char_1",
          "position": "LEFT",
          "action": "waves happily and celebrates",
          "expression": "HAPPY",
          "isSpeaking": true,
          "gazeTarget": "TOWARDS_OTHER_CHARACTER"
        },
        {
          "characterId": "char_2",
          "position": "RIGHT",
          "action": "hops joyfully with its mother",
          "expression": "HAPPY",
          "isSpeaking": false,
          "gazeTarget": "TOWARDS_OTHER_CHARACTER"
        }
      ],
      "sceneAtmosphere": "Joyful climax"
    }
  ],
  "moral": "दूसरों की निःस्वार्थ मदद करना ही सच्ची खुशी और अच्छाई है।",
  "ctaMessage": "रोज़ाना नई शिक्षाप्रद कहानियों के लिए अभी फॉलो करें: @kahanikiduniya58",
  "fullNarration": "सुंदर जंगल में राहुल घूम रहा था, तभी उसकी नज़र एक नन्हे खरगोश पर पड़ी। राहुल ने प्यार से पूछा, 'तुम यहाँ अकेले क्यों बैठे हो? क्या रास्ता भटक गए?' खरगोश ने अपनी आँखों से इशारा किया कि वो अपनी माँ से बिछड़ गया है। राहुल ने अपनी सूझबूझ से नन्हे खरगोश को उसकी माँ से सकुशल मिला दिया!"
}`;

    if (!CONFIG.gemini.apiKey) {
      return this.createFallbackAnalysis(story, targetPart);
    }

    try {
      const res = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.gemini.model}:generateContent?key=${CONFIG.gemini.apiKey}`,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        },
        { timeout: 25000 }
      );

      const parsed = JSON.parse(res.data?.candidates?.[0]?.content?.parts?.[0]?.text);
      console.log(`[StoryAnalyzer] ✓ Story Analyzed! Extracted ${parsed.characters?.length || 0} characters across ${parsed.scenes?.length || 0} planned scenes.`);
      return parsed as AnalyzedStoryPackage;
    } catch (err: any) {
      console.warn('[StoryAnalyzer] Gemini API note, using fallback story analysis:', err.message);
      return this.createFallbackAnalysis(story, targetPart);
    }
  }

  /**
   * Deterministic fallback story analysis for offline/fallback scenarios.
   */
  public static createFallbackAnalysis(story: { title: string; description: string }, targetPart: number = 1): AnalyzedStoryPackage {
    const isAnimalTheme = story.title.includes('गधा') || story.title.includes('गाय') || story.title.includes('हाथी') || story.title.includes('खरगोश');
    const isTwoBrothers = story.title.includes('भाई') || story.title.includes('दोस्त');

    let characters: StoryCharacter[] = [];
    let locationType: LocationType = 'INDIAN_VILLAGE';

    if (isAnimalTheme) {
      locationType = 'FARMLAND';
      characters = [
        {
          id: 'char_1',
          name: 'श्रीनिवास (Srinivas)',
          species: 'HUMAN',
          role: 'MAIN',
          gender: 'MALE',
          ageGroup: 'YOUNG_ADULT',
          appearance: {
            hairStyle: 'Short black hair',
            hairColor: '#0f172a',
            skinTone: '#fed7aa',
            eyeColor: '#451a03',
            bodyBuild: 'Farmer build',
            heightRatio: 1.0,
          },
          clothing: {
            outfit: 'Cotton Kurta and Dhoti',
            primaryColor: '#ea580c',
            secondaryColor: '#fef08a',
            distinctiveFeatures: 'Bright expressive eyes',
          },
          personality: 'Hardworking, patient',
        },
        {
          id: 'char_2',
          name: 'गाय (Gau Mata)',
          species: 'ANIMAL',
          role: 'SUPPORTING',
          gender: 'FEMALE',
          ageGroup: 'ANIMAL_LARGE',
          appearance: {
            hairStyle: 'White glossy coat',
            hairColor: '#ffffff',
            skinTone: '#f8fafc',
            eyeColor: '#1e293b',
            bodyBuild: 'Healthy Indian cow',
            heightRatio: 0.85,
          },
          clothing: {
            outfit: 'Brass bell necklace',
            primaryColor: '#facc15',
            secondaryColor: '#dc2626',
            distinctiveFeatures: 'Gentle curved horns and bell',
          },
          personality: 'Calm, mysterious, affectionate',
        },
      ];
    } else if (isTwoBrothers) {
      locationType = 'INDIAN_VILLAGE';
      characters = [
        {
          id: 'char_1',
          name: 'बड़ा भाई (Elder Brother)',
          species: 'HUMAN',
          role: 'MAIN',
          gender: 'MALE',
          ageGroup: 'YOUNG_ADULT',
          appearance: {
            hairStyle: 'Neat slicked black hair',
            hairColor: '#0f172a',
            skinTone: '#fed7aa',
            eyeColor: '#451a03',
            bodyBuild: 'Tall slim build',
            heightRatio: 1.0,
          },
          clothing: {
            outfit: 'Silk Kurta with gold embroidery',
            primaryColor: '#ea580c',
            secondaryColor: '#ca8a04',
            distinctiveFeatures: 'Confident expressive eyebrows',
          },
          personality: 'Clever, ambitious',
        },
        {
          id: 'char_2',
          name: 'छोटा भाई (Younger Brother)',
          species: 'HUMAN',
          role: 'SUPPORTING',
          gender: 'MALE',
          ageGroup: 'YOUNG_ADULT',
          appearance: {
            hairStyle: 'Wavy black hair with bangs',
            hairColor: '#0f172a',
            skinTone: '#fed7aa',
            eyeColor: '#451a03',
            bodyBuild: 'Youthful athletic build',
            heightRatio: 0.92,
          },
          clothing: {
            outfit: 'Simple cotton teal Kurta and white pajama',
            primaryColor: '#0284c7',
            secondaryColor: '#bae6fd',
            distinctiveFeatures: 'Kind honest eyes',
          },
          personality: 'Humble, honest, hardworking',
        },
      ];
    } else {
      locationType = 'INDIAN_VILLAGE';
      characters = [
        {
          id: 'char_1',
          name: 'राजू (Raju)',
          species: 'HUMAN',
          role: 'MAIN',
          gender: 'MALE',
          ageGroup: 'CHILD',
          appearance: {
            hairStyle: 'Parted black hair',
            hairColor: '#0f172a',
            skinTone: '#fed7aa',
            eyeColor: '#451a03',
            bodyBuild: 'Young boy',
            heightRatio: 0.75,
          },
          clothing: {
            outfit: 'Bright saffron Kurta and pajama',
            primaryColor: '#ea580c',
            secondaryColor: '#facc15',
            distinctiveFeatures: 'Cheerful smile',
          },
          personality: 'Curious and friendly',
        },
        {
          id: 'char_2',
          name: 'मीना (Meena)',
          species: 'HUMAN',
          role: 'SUPPORTING',
          gender: 'FEMALE',
          ageGroup: 'CHILD',
          appearance: {
            hairStyle: 'Two braided pigtails with ribbons',
            hairColor: '#0f172a',
            skinTone: '#fed7aa',
            eyeColor: '#451a03',
            bodyBuild: 'Young girl',
            heightRatio: 0.72,
          },
          clothing: {
            outfit: 'Traditional salwar suit with dupatta',
            primaryColor: '#db2777',
            secondaryColor: '#fbcfe8',
            distinctiveFeatures: 'Pink ribbons and bright eyes',
          },
          personality: 'Playful and intelligent',
        },
      ];
    }

    const scenes: PlannedScene[] = [
      {
        sceneNumber: 1,
        headline: 'कहानी की शुरुआत',
        captionText: `${story.title} की शुरुआत एक सुंदर गाँव से होती है, जहाँ सब मिलजुल कर रहते थे।`,
        locationType,
        timeOfDay: 'MORNING',
        cameraShot: 'TWO_SHOT',
        charactersPresent: [
          {
            characterId: characters[0].id,
            position: 'LEFT',
            action: 'speaks cheerfully',
            expression: 'HAPPY',
            isSpeaking: true,
            gazeTarget: 'TOWARDS_OTHER_CHARACTER',
          },
          {
            characterId: characters[1].id,
            position: 'RIGHT',
            action: 'listens attentively',
            expression: 'CURIOUS',
            isSpeaking: false,
            gazeTarget: 'TOWARDS_OTHER_CHARACTER',
          },
        ],
        sceneAtmosphere: 'Fresh morning start',
      },
      {
        sceneNumber: 2,
        headline: 'आपसी बातचीत',
        captionText: `दोनों ने मिलकर एक दूसरे की बात को ध्यान से सुना और नई योजना बनाई।`,
        locationType,
        timeOfDay: 'MORNING',
        cameraShot: 'MEDIUM_INTERACTION',
        charactersPresent: [
          {
            characterId: characters[0].id,
            position: 'LEFT',
            action: 'gestures with hand while speaking',
            expression: 'HAPPY',
            isSpeaking: true,
            gazeTarget: 'TOWARDS_OTHER_CHARACTER',
          },
          {
            characterId: characters[1].id,
            position: 'RIGHT',
            action: 'nods and smiles',
            expression: 'HAPPY',
            isSpeaking: false,
            gazeTarget: 'TOWARDS_OTHER_CHARACTER',
          },
        ],
        sceneAtmosphere: 'Cooperative discussion',
      },
      {
        sceneNumber: 3,
        headline: 'रोमांचक मोड़',
        captionText: `तभी कुछ ऐसा हुआ जिसने दोनों को सोचने पर मजबूर कर दिया और स्थिति बदल गई।`,
        locationType,
        timeOfDay: 'AFTERNOON',
        cameraShot: 'TWO_SHOT',
        charactersPresent: [
          {
            characterId: characters[0].id,
            position: 'LEFT',
            action: 'looks surprised',
            expression: 'SURPRISED',
            isSpeaking: false,
            gazeTarget: 'TOWARDS_OTHER_CHARACTER',
          },
          {
            characterId: characters[1].id,
            position: 'RIGHT',
            action: 'speaks urgently',
            expression: 'CURIOUS',
            isSpeaking: true,
            gazeTarget: 'TOWARDS_OTHER_CHARACTER',
          },
        ],
        sceneAtmosphere: 'Dramatic suspense',
      },
      {
        sceneNumber: 4,
        headline: 'सच्ची सीख',
        captionText: `आपसी प्यार, समझदारी और सच्चाई से उन्होंने हर मुश्किल को आसानी से सुलझा लिया!`,
        locationType,
        timeOfDay: 'SUNSET',
        cameraShot: 'TWO_SHOT',
        charactersPresent: [
          {
            characterId: characters[0].id,
            position: 'LEFT',
            action: 'celebrates with smile',
            expression: 'HAPPY',
            isSpeaking: true,
            gazeTarget: 'TOWARDS_OTHER_CHARACTER',
          },
          {
            characterId: characters[1].id,
            position: 'RIGHT',
            action: 'waves happily',
            expression: 'HAPPY',
            isSpeaking: false,
            gazeTarget: 'TOWARDS_OTHER_CHARACTER',
          },
        ],
        sceneAtmosphere: 'Heartwarming resolution',
      },
    ];

    return {
      title: story.title,
      hindiTitle: story.title,
      synopsis: story.description,
      isMultiPart: targetPart === 1,
      partNumber: targetPart,
      partLabel: targetPart === 1 ? 'भाग १ / PART 1' : 'भाग २ / PART 2',
      characters,
      environments: [
        {
          locationId: 'loc_1',
          locationType,
          timeOfDay: 'MORNING',
          description: 'Authentic Indian setting matching the story theme',
        },
      ],
      scenes,
      moral: 'आपसी समझदारी और सहयोग से हर कठिनाई आसान हो जाती है।',
      ctaMessage: 'रोज़ाना नई शिक्षाप्रद कहानियों के लिए अभी फॉलो करें: @kahanikiduniya58',
      fullNarration: scenes.map(s => s.captionText).join(' '),
    };
  }
}
