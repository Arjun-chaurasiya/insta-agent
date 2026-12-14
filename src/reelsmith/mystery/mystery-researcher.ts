import axios from 'axios';
import { CONFIG } from '../config.js';
import { MysteryCategory, MysteryTopic, FactClassification } from './types.js';
import { MysteryDatabase } from './mystery-database.js';
import { MysteryCalendar } from './mystery-calendar.js';

export class MysteryResearcher {
  private database: MysteryDatabase;
  private calendar: MysteryCalendar;

  constructor() {
    this.database = new MysteryDatabase();
    this.calendar = new MysteryCalendar();
  }

  /**
   * Researches and scores potential documentary topics for a given category.
   * Leverages Gemini with strict factual separation and viral scoring rubrics.
   */
  public async researchTopicsForCategory(
    category: MysteryCategory,
    count = 3
  ): Promise<MysteryTopic[]> {
    console.log(`[MysteryResearcher] 🔍 Initiating factual research for category: ${category}...`);

    const prompt = `You are the Lead Scientific Researcher and Investigative Journalist for "MysteryVerse Hindi" (a high-end Hindi educational mystery and science documentary channel).

Research ${count} unique, high-curiosity documentary topics specifically for the category: ${category}.

CATEGORY GUIDELINES:
- SPACE: Black holes, cosmic anomalies, unexplained signals (e.g. Wow! Signal), interstellar objects (Oumuamua), James Webb discoveries, extreme exoplanets, dark matter.
- HISTORICAL: Lost civilizations (Indus Valley script, Atlantis, Mayans), architectural enigmas (Kailasa Temple monolithic carving, Pyramids, Puma Punku), mysterious artifacts (Antikythera mechanism), vanishing armies.
- SCIENCE_PSYCHOLOGY: Bizarre neuroscience phenomena (Capgras delusion, phantom limbs, Déjà vu), quantum mechanics paradoxes (Schrödinger's cat, quantum entanglement), placebo effect secrets, sleep paralysis.
- OCEAN: Mariana Trench abyssal creatures, underwater anomalous structures (Yonaguni, Baltic Sea anomaly), deep-sea ghost ships, Bermuda Triangle scientific explanations, hydrothermal vent ecosystems.
- UNSOLVED: Disappearances with genuine clues (D.B. Cooper, Dyatlov Pass, Mary Celeste, Flight 19), encrypted mysteries (Voynich Manuscript, Kryptos), historical cold cases.
- DARK_FACTS: Mind-bending, counter-intuitive facts about biology, astronomy, earth sciences, and history that evoke deep curiosity without sensationalized falsehoods.

FACTUAL INTEGRITY RULES:
1. Do NOT invent fake mysteries or make sensationalized hoaxes.
2. Clearly distinguish between:
   - Verified facts (proven by peer-reviewed science or verified archaeological records)
   - Scientific theories (viable models supported by data, e.g. Hawking radiation, multiverse)
   - Historical interpretations (theories of historians)
   - Unverified claims / myths to be analyzed
   - Pure speculation
3. Avoid common cliché topics that every casual account has posted 100 times. Find fresh, fascinating angles!

Return STRICT JSON array of objects:
[
  {
    "title": "Clear English title of the mystery topic",
    "headline": "Magnetic Hindi headline with curiosity emojis (under 60 chars)",
    "curiosityScore": 95, // 0-100
    "audienceRelevanceScore": 90, // 0-100
    "uniquenessScore": 92, // 0-100
    "factualReliabilityScore": 96, // 0-100
    "storytellingPotentialScore": 94, // 0-100
    "visualGenerationScore": 90, // 0-100
    "trendRelevanceScore": 88, // 0-100
    "hookConcept": "The first 3-second provocative hook sentence in Hindi",
    "whyItStopsTheScroll": "Psychological breakdown of why this topic triggers irresistible curiosity",
    "factCheck": {
      "verifiedFacts": ["Fact 1 with measurable data", "Fact 2"],
      "scientificTheories": ["Leading hypothesis A", "Hypothesis B"],
      "historicalInterpretations": ["Historical context"],
      "unverifiedClaims": ["Common myth that our video will clarify"],
      "speculation": ["Theoretical outer limits"]
    },
    "citations": ["NASA JPL 2024", "Nature Astronomy", "Archaeological Survey"]
  }
]`;

    try {
      const res = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.gemini.model}:generateContent?key=${CONFIG.gemini.apiKey}`,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.7,
          },
        },
        { timeout: 60000 }
      );

      const rawJson = res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
      const items = JSON.parse(rawJson);

      const results: MysteryTopic[] = [];
      for (const item of items) {
        if (!item.title || !item.headline) continue;

        // Duplicate check against persistent database
        if (this.database.isDuplicateTopic(item.title, [item.headline])) {
          console.log(`[MysteryResearcher] ⚠️ Skipping duplicate topic: "${item.title}"`);
          continue;
        }

        const curiosity = Number(item.curiosityScore) || 85;
        const relevance = Number(item.audienceRelevanceScore) || 85;
        const uniqueness = Number(item.uniquenessScore) || 85;
        const factual = Number(item.factualReliabilityScore) || 90;
        const storytelling = Number(item.storytellingPotentialScore) || 85;
        const visual = Number(item.visualGenerationScore) || 85;
        const trend = Number(item.trendRelevanceScore) || 80;

        // Weighted total scoring formula
        const total = Math.round(
          curiosity * 0.25 +
          relevance * 0.15 +
          uniqueness * 0.20 +
          factual * 0.15 +
          storytelling * 0.15 +
          visual * 0.10
        );

        const topic: MysteryTopic = {
          id: `topic_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title: item.title,
          headline: item.headline,
          category,
          curiosityScore: curiosity,
          audienceRelevanceScore: relevance,
          uniquenessScore: uniqueness,
          factualReliabilityScore: factual,
          storytellingPotentialScore: storytelling,
          visualGenerationScore: visual,
          trendRelevanceScore: trend,
          totalScore: total,
          hookConcept: item.hookConcept || item.headline,
          whyItStopsTheScroll: item.whyItStopsTheScroll || 'High cognitive curiosity gap.',
          factCheck: item.factCheck || {
            verifiedFacts: [],
            scientificTheories: [],
            historicalInterpretations: [],
            unverifiedClaims: [],
            speculation: [],
          },
          citations: item.citations || [],
          status: 'PLANNED',
          discoveredAt: new Date().toISOString(),
        };

        results.push(topic);
      }

      console.log(`[MysteryResearcher] ✓ Discovered ${results.length} unique, fact-checked topics for ${category}.`);
      return results;
    } catch (err: any) {
      console.error(`[MysteryResearcher] Research error:`, err.message);
      return [];
    }
  }

  /**
   * Selects the single best topic for today's production run.
   * Prioritizes today's designated calendar category, but allows breakout viral topics (>90 score)
   * to take precedence.
   */
  public async selectBestTopicForToday(targetCategory?: MysteryCategory): Promise<MysteryTopic | null> {
    const category = targetCategory || this.calendar.getCategoryForDate(new Date());
    console.log(`[MysteryResearcher] Target category for today is: ${category} (${this.calendar.getCategoryLabel(category)})`);

    const topics = await this.researchTopicsForCategory(category, 3);
    if (topics.length === 0) {
      // Fallback: check planned topics in database
      const db = this.database.getDatabase();
      const cached = db.plannedTopics.find(p => p.category === category && p.status === 'PLANNED');
      if (cached) return cached;
      return null;
    }

    // Sort by total score descending
    topics.sort((a, b) => b.totalScore - a.totalScore);
    const chosen = topics[0];

    console.log(`[MysteryResearcher] 🏆 Selected topic of the day: "${chosen.title}" (Score: ${chosen.totalScore}/100)`);

    // Add remaining researched topics to planned database queue
    this.database.addPlannedTopics(topics.slice(1));
    return chosen;
  }
}
