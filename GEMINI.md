# Project Architecture & Instructions

## Core Mandates

### 1. 100% Complete & Self-Contained Storytelling Policy
- **Universal Rule:** Every single story reel generated for the Story channel (`@kahanikiduniya58`) **MUST BE 100% COMPLETE, SATISFYING, AND FULLY RESOLVED**.
- **No Unfinished Cliffhangers:** A reel must never cut off with "आगे क्या हुआ? जानने के लिए अगला भाग देखें" or defer plot resolution to a separate video.
- **Mandatory 4-Scene Narrative Arc:**
  - **Scene 1 (Beginning / Hook):** Introduces the core characters, peaceful/intriguing setting, and the initial situation.
  - **Scene 2 (Rising Conflict):** The central dilemma, dispute, or unexpected challenge facing the characters.
  - **Scene 3 (Turning Point / Climax):** The clever realization, courageous act, or heartfelt cooperation to overcome the dilemma.
  - **Scene 4 (Heartwarming Resolution & Moral Payoff):** The problem is completely solved, peace/happiness is restored, and an inspiring moral lesson (**सच्ची सीख / जीवन की सीख**) is delivered.
### 3. संपूर्ण हिंदी कहानी निर्देश (Mandatory Hindi Language & Story Rules)
- **भाषा और संवाद (Language & Tone):** पूरी कहानी, सभी ४ दृश्य, शीर्षक, सबटाइटल्स और संवाद शुद्ध, स्वाभाविक और भावपूर्ण हिंदी में होने चाहिए (कोई भी अंग्रेजी शब्द नहीं)।
- **पूर्ण कथा चाप (Complete Story Arc):** कहानी का पूरा घटनाक्रम उसी एक रील वीडियो में समाप्त होना चाहिए। किसी भी दृश्य में कहानी को अधूरा या 'आगे क्या हुआ' पर न छोड़ें।
- **सुखद अंत और सीख (Resolution & Moral):** दृश्य ४ में समस्या का सुखद समाधान और कहानी की मुख्य सीख ("सीख: ...") स्पष्ट रूप से सुनाई और दिखाई देनी चाहिए।
- **४ दृश्यों की संरचना (4-Scene Structure):**
  - **दृश्य १:** ✨ शुरुआत (शुरुआती मोड़ व पात्रों का परिचय)
  - **दृश्य २:** 📖 बातचीत (बड़ी चुनौती या समस्या)
  - **दृश्य ३:** ⚡ समझदारी (रोमांचक मोड़ व समझदारी भरा प्रयास)
  - **दृश्य ४:** 🌟 सच्ची सीख (सुखद अंत, समस्या का समाधान और जीवन की सीख)


### 2. 100% Complete AI Video Generation Pipeline
- **No Programmatic/Scripted Drawing:** Programmatic canvas shape-drawing is strictly disabled in favor of true AI video generation.
- **Supported AI Video Models:**
  1. **Google Veo 3.1 Lite (`veo-3.1-lite-generate-001` on Google Cloud Vertex AI)** — Primary default provider.
  2. **Replicate (`wan-video/wan-2.1-t2v-14b`, `minimax/video-01`, Kling)**.
  3. **Luma Dream Machine (Ray 1 / Ray 2)**.
  4. **Fal.ai (Wan2.1 / Minimax / Kling)**.
- **Detailed Prompt Composition:** Every prompt sent to the AI video generator must contain exhaustive details:
  - Character descriptions (names, species, skin tone, hair style, traditional Indian attire with primary & secondary colors, distinctive accessories).
  - Exact staging and blocking (positions, actions, facial expressions, gaze direction towards other characters).
  - Authentic environment, time of day, and volumetric atmospheric lighting.
  - Dialogue context, camera movements (slow dynamic push-in), and 9:16 vertical 3D Pixar/Ghibli aesthetic.
- **Post-Generation Quality Gate:** Once AI video clips are generated and assembled, `AnimationQualityGate` validates stream specifications, audio sync, and motion before publication.
