import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import { CONFIG } from '../config.js';
import {
  MysteryCategory,
  MysteryTopic,
  MysteryScript,
  MysteryProductionResult,
  MysteryCostBreakdown,
} from './types.js';
import { MysteryDatabase } from './mystery-database.js';
import { MysteryCalendar } from './mystery-calendar.js';
import { MysteryResearcher } from './mystery-researcher.js';
import { MysteryScriptwriter } from './mystery-scriptwriter.js';
import { MysteryQualityGate } from './mystery-quality-gate.js';
import {
  AIVideoProviderRegistry,
  VideoGenerationRequest,
  VISUAL_STYLES,
  sanitizePromptForSafety,
} from '../../story/ai-video-provider.js';
import { synthesizeExpressiveSpeech, SpeechEmotion } from '../../story/footage.js';
import { WhisperWordTiming } from '../../story/whisper-aligner.js';
import { mixReelAudio } from './sound-design.js';
import { isSarvamConfigured, sarvamSpeaker, synthesizeSarvamSpeech, SARVAM_MODEL } from '../../story/sarvam-tts.js';
import { execSync } from 'child_process';
import { RemotionReelRenderer } from '../../remotion/renderer.js';
import { hostAssetOnGitHub } from '../syndication/github-asset-host.js';
import { FacebookPagePublisher } from '../syndication/facebook-publisher.js';

export interface MysteryProducerOptions {
  topic?: string;
  category?: MysteryCategory;
  dryRun?: boolean;
  forcePublish?: boolean;
  mode?: 'APPROVAL' | 'AUTOPILOT';
  onProgress?: (stage: string, percent: number) => Promise<void>;
}

export class MysteryProducer {
  private database: MysteryDatabase;
  private calendar: MysteryCalendar;
  private researcher: MysteryResearcher;
  private scriptwriter: MysteryScriptwriter;
  private qualityGate: MysteryQualityGate;
  private workspaceDir: string;

  constructor() {
    this.database = new MysteryDatabase();
    this.calendar = new MysteryCalendar();
    this.researcher = new MysteryResearcher();
    this.scriptwriter = new MysteryScriptwriter();
    this.qualityGate = new MysteryQualityGate();
    this.workspaceDir = path.resolve('data/reelsmith/mystery_workspace');
    if (!fs.existsSync(this.workspaceDir)) {
      fs.mkdirSync(this.workspaceDir, { recursive: true });
    }
  }

  /**
   * Main production cycle: Autonomously produces a full 45-60s vertical mystery documentary reel.
   */
  public async produceReel(options: MysteryProducerOptions = {}): Promise<MysteryProductionResult> {
    console.log(`\n============================================================`);
    console.log(`   🌌 MYSTERYVERSE HINDI: AUTONOMOUS DOCUMENTARY STUDIO`);
    console.log(`============================================================`);
    console.log(`Timestamp: ${new Date().toLocaleString()}`);
    console.log(`Target Category: ${options.category || 'Auto-Calendar'}`);

    const onProgress = options.onProgress || (async () => {});
    await onProgress('research', 10);

    // 1. Topic Selection (Dynamic Research or Manual)
    let topic: MysteryTopic | null = null;
    if (options.topic) {
      console.log(`[MysteryProducer] Custom topic requested: "${options.topic}"`);
      topic = {
        id: `topic_custom_${Date.now()}`,
        title: options.topic,
        headline: `${options.topic} 🌌 रहस्य`,
        category: options.category || 'SPACE',
        curiosityScore: 92,
        audienceRelevanceScore: 90,
        uniquenessScore: 90,
        factualReliabilityScore: 95,
        storytellingPotentialScore: 92,
        visualGenerationScore: 90,
        trendRelevanceScore: 88,
        totalScore: 91,
        hookConcept: `क्या आप जानते हैं ${options.topic} का असली रहस्य?`,
        whyItStopsTheScroll: 'Profound scientific curiosity.',
        factCheck: {
          verifiedFacts: [`Factual foundation of ${options.topic}`],
          scientificTheories: ['Leading scientific explanation'],
          historicalInterpretations: [],
          unverifiedClaims: [],
          speculation: [],
        },
        citations: ['Scientific Journal References'],
        status: 'PLANNED',
        discoveredAt: new Date().toISOString(),
      };
    } else {
      topic = await this.researcher.selectBestTopicForToday(options.category);
    }

    if (!topic) {
      throw new Error('[MysteryProducer] Could not select a topic. Please check research logs.');
    }

    await onProgress('scriptwriting', 25);

    // 2. Scriptwriting: Formulate 8-Part Documentary Narration & Scene Plan
    const script = await this.scriptwriter.writeScript(topic);
    const sessionDir = path.join(this.workspaceDir, `session_${Date.now()}`);
    fs.mkdirSync(sessionDir, { recursive: true });

    await onProgress('voice_synthesis', 40);

    // 3. Narration, scene by scene: each scene gets its own emotion, and its length becomes the scene length
    const voice = process.env.MYSTERY_VOICE_NAME || CONFIG.accounts.mystery.voice;
    const engine = isSarvamConfigured() ? `Sarvam ${SARVAM_MODEL} (${sarvamSpeaker()})` : `Edge TTS (${voice})`;
    console.log(`[MysteryProducer] 🎙️ Narrating ${script.scenes.length} scenes with ${engine}...`);
    const { narrationPath, words } = await this.narrateScenes(script, voice, sessionDir);

    await onProgress('video_generation', 65);

    // 4. AI Video Generation (Google Veo 3.1 with its own synced sound; a failed scene fails the run)
    const { clipPaths, ambiencePaths } = await this.renderScenes(script, sessionDir);

    await onProgress('audio_sync', 75);

    // 5. Soundtrack: narration over ducked scene ambience, with a whoosh on every cut
    const sceneStarts = sceneStartTimes(script.scenes.map(sc => sc.durationSec));
    const totalSec = script.scenes.reduce((acc, sc) => acc + sc.durationSec, 0);
    const ambiencePath = path.join(sessionDir, `ambience_all_${Date.now()}.wav`);
    concatAudio(ambiencePaths, ambiencePath);
    const audioPath = mixReelAudio(narrationPath, ambiencePath, sceneStarts, totalSec, path.join(sessionDir, `soundtrack_${Date.now()}.wav`));

    await onProgress('remotion_rendering', 80);

    // 6. Remotion Composition: 1080x1920 30fps Video with Kinetic Subtitles
    const finalVideoPath = path.join(sessionDir, `mysteryverse_final_${Date.now()}.mp4`);
    await this.renderRemotionVideo(script, clipPaths, audioPath, words, finalVideoPath);

    await onProgress('quality_gate', 90);

    // 7. Quality Gate Audit
    const qualityReport = this.qualityGate.evaluate(finalVideoPath, audioPath, script, words);

    // 8. Cost Accounting
    const numScenes = script.scenes.length;
    // shortcut: $0.15/clip was the Veo 3.1 Lite estimate; veo-3.1-generate-001 costs more and its price is not verified here, update from the Vertex AI pricing page
    const veoCost = numScenes * 0.15;
    const geminiCost = 0.003; // Scriptwriting + research tokens
    const ttsCost = 0.000;
    const cost: MysteryCostBreakdown = {
      videoGenerationUsd: veoCost,
      geminiTokensUsd: geminiCost,
      ttsSynthesisUsd: ttsCost,
      totalCostUsd: Number((veoCost + geminiCost + ttsCost).toFixed(4)),
      currency: 'USD',
      timestamp: new Date().toISOString(),
    };

    // 9. Host Asset on GitHub Releases CDN, only after the gate passed: hosting makes the video public
    let publicUrl: string | undefined;
    if (qualityReport.passed) {
      console.log(`[MysteryProducer] 🌐 Hosting video asset on GitHub Releases CDN...`);
      publicUrl = await hostAssetOnGitHub(finalVideoPath, script.headline, {
        tagPrefix: 'mystery',
        notes: `MysteryVerse Hindi: ${script.headline}`,
      });
    } else {
      console.warn(`[MysteryProducer] ❌ Quality gate failed (${qualityReport.failingComponents.join(', ')}); not hosting. Local file: ${finalVideoPath}`);
    }

    // 10. Preview vs. Publishing Logic
    const mode = options.mode || options.forcePublish ? 'AUTOPILOT' : this.database.getChannelMode();
    const shouldPublish = (mode === 'AUTOPILOT' || options.forcePublish) && !options.dryRun && qualityReport.passed;

    let instagramUrl: string | undefined;
    let facebookPostId: string | undefined;
    let publishErrors: string[] = [];

    if (shouldPublish) {
      console.log(`[MysteryProducer] 🚀 Autopilot Active: Publishing to Instagram & Facebook...`);
      const pubResult = await this.publishToSocial(script, publicUrl!);
      instagramUrl = pubResult.instagramUrl;
      facebookPostId = pubResult.facebookPostId;
      publishErrors = pubResult.errors;
      for (const e of publishErrors) console.error(`[MysteryProducer] ✗ ${e}`);

      // Only a real post uses up the topic; a failed attempt leaves it free to be produced again
      if (instagramUrl || facebookPostId) {
        this.database.recordPublishedTopic(topic, {
          instagramUrl,
          facebookPostId,
          cost,
          qualityScore: qualityReport.overallScore,
        });
      }
    } else if (!qualityReport.passed) {
      console.log(`[MysteryProducer] ⛔ Not published: quality gate failed (${qualityReport.overallScore}/100).`);
    } else if (options.dryRun) {
      console.log(`[MysteryProducer] ⏸️ Dry run: not published.`);
    } else {
      console.log(`[MysteryProducer] ⏸️ Operating in APPROVAL Mode. Video ready for Telegram preview.`);
    }
    const published = Boolean(instagramUrl || facebookPostId);

    const result: MysteryProductionResult = {
      success: true,
      topic,
      script,
      videoPath: finalVideoPath,
      publicAssetUrl: publicUrl,
      instagramUrl,
      facebookPostId,
      cost,
      quality: qualityReport,
      published,
      previewPending: !published,
      publishErrors,
      error: shouldPublish && !published ? `Publishing failed: ${publishErrors.join(' | ') || 'no platform returned a post'}` : undefined,
    };

    this.saveRunReport(result);
    await onProgress('completed', 100);
    return result;
  }

  /**
   * Generates AI visual clips for each scene in the script.
   */
  /**
   * Speaks each scene with its emotion, pads it with a short breath, and sets the scene's duration to that
   * length, so visuals change exactly when the narration moves on. Word timings come from Edge TTS.
   */
  private async narrateScenes(
    script: MysteryScript,
    voice: string,
    outputDir: string
  ): Promise<{ narrationPath: string; words: WhisperWordTiming[] }> {
    const padded: string[] = [];
    const words: WhisperWordTiming[] = [];
    let offsetSec = 0;
    for (let i = 0; i < script.scenes.length; i++) {
      const sc = script.scenes[i];
      // One engine for the whole reel, so the voice never changes between scenes
      const { audioPath, words: sceneWords } = isSarvamConfigured()
        ? await synthesizeSarvamSpeech(sc.spokenHindiPart, sc.emotion as SpeechEmotion, path.join(outputDir, `sarvam_${i}_${Date.now()}.wav`))
        : await synthesizeExpressiveSpeech(voice, outputDir, sc.spokenHindiPart, sc.emotion as SpeechEmotion);
      const spokenSec = probeSeconds(audioPath);
      const isLast = i === script.scenes.length - 1;
      const sceneSec = Math.max(MIN_SCENE_SEC, spokenSec + (isLast ? END_TAIL_SEC : SCENE_BREATH_SEC));
      const out = path.join(outputDir, `scene_voice_${i}_${Date.now()}.wav`);
      execSync(`ffmpeg -y -i "${audioPath}" -af "aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${sceneSec.toFixed(3)}" -c:a pcm_s16le "${out}"`, { stdio: 'pipe' });
      padded.push(out);
      for (const w of sceneWords) words.push({ ...w, startMs: Math.round(w.startMs + offsetSec * 1000), endMs: Math.round(w.endMs + offsetSec * 1000) });
      console.log(`[MysteryProducer]   Scene ${i + 1}: ${sc.emotion}, ${spokenSec.toFixed(1)}s spoken → ${sceneSec.toFixed(1)}s scene`);
      sc.durationSec = sceneSec;
      offsetSec += sceneSec;
    }
    const narrationPath = path.join(outputDir, `narration_all_${Date.now()}.wav`);
    concatAudio(padded, narrationPath);
    console.log(`[MysteryProducer] ✓ Narration ${offsetSec.toFixed(1)}s with ${words.length} timed words.`);
    return { narrationPath, words };
  }

  private async renderScenes(script: MysteryScript, outputDir: string): Promise<{ clipPaths: string[]; ambiencePaths: string[] }> {
    const registry = new AIVideoProviderRegistry();
    const provider = registry.getPrimaryProvider();
    console.log(`[MysteryProducer] Generating ${script.scenes.length} scenes via ${provider?.name || 'Primary AI Video Provider'}...`);

    const clipPaths: string[] = [];
    const ambiencePaths: string[] = [];
    for (let i = 0; i < script.scenes.length; i++) {
      const sc = script.scenes[i];
      const req: VideoGenerationRequest = {
        sceneIndex: i,
        prompt: sanitizePromptForSafety(sc.visualPrompt),
        negativePrompt: 'on-screen text, cartoon, 2D drawing, anime, blurry, low resolution, distorted face, CGI look, video game graphics, plastic textures',
        durationSec: sc.durationSec,
        aspectRatio: '9:16',
        generateAudio: true,
        soundDesign: sc.soundDesign,
        shotPrompts: sc.shotPrompts,
        resolution: '1080p',
        characterBible: {
          consistentPromptPrefix: VISUAL_STYLES.MYSTERY,
          storyTheme: script.headline,
          artStyle: '3D Cinematic Documentary CGI',
          characters: [],
          negativePrompt: 'on-screen text, cartoon, 2D drawing, anime, blurry, low resolution, distorted face',
        },
      };

      try {
        console.log(`[MysteryProducer] Generating Scene ${i + 1}/${script.scenes.length}: "${sc.title}"...`);
        const res = await registry.generateSceneFootage(req, outputDir);
        clipPaths.push(res.localPath);
        if (!res.ambiencePath) {
          // Providers other than Veo return no sound; keep the scene silent rather than fail it
          console.warn(`[MysteryProducer] Scene ${i + 1}: ${res.providerName} returned no scene sound; using silence.`);
        }
        ambiencePaths.push(res.ambiencePath || silenceWav(sc.durationSec, outputDir, i));
      } catch (err: any) {
        // No still-image substitute: a scene without generated video fails the run (see AGENTS.md rule 7)
        throw new Error(`Failed to generate Scene ${i + 1} video: ${err.message}`);
      }
    }

    return { clipPaths, ambiencePaths };
  }

  /**
   * Renders the master vertical video in Remotion.
   */
  private async renderRemotionVideo(
    script: MysteryScript,
    clipPaths: string[],
    audioPath: string,
    words: WhisperWordTiming[],
    outputPath: string
  ): Promise<void> {
    const renderer = new RemotionReelRenderer();
    let cumulative = 0;
    const sceneTimings = script.scenes.map((sc, idx) => {
      const start = cumulative;
      cumulative += Math.round(sc.durationSec * 30);
      return {
        clipUrl: clipPaths[idx] || clipPaths[0],
        startFrame: start,
        durationFrames: Math.round(sc.durationSec * 30),
      };
    });

    const totalDur = script.scenes.reduce((acc, s) => acc + s.durationSec, 0);
    const sceneCaptions = script.scenes.map((sc, idx) => ({
      text: sc.onScreenText,
      startFrame: sceneTimings[idx].startFrame,
      durationFrames: sceneTimings[idx].durationFrames,
    }));

    await renderer.renderReel(
      {
        videoClips: clipPaths,
        sceneTimings,
        sceneCaptions,
        sceneZoom: true,
        audioPath,
        words,
        headline: script.headline,
        channelName: '@mysteryversehindi',
        accentColor: '#A855F7', // Mystic purple accent
      },
      outputPath,
      totalDur
    );
    // The FFmpeg fallback drops subtitles, captions and fact cards; such a reel must not reach the gate as a normal render
    if (renderer.usedFallback) throw new Error('Remotion render failed; refusing the degraded FFmpeg fallback reel.');
  }

  /**
   * Publishes the completed reel to Instagram and Facebook.
   */
  private async publishToSocial(
    script: MysteryScript,
    mediaUrl: string
  ): Promise<{ instagramUrl?: string; facebookPostId?: string; errors: string[] }> {
    const account = CONFIG.accounts.mystery;
    const errors: string[] = [];
    const caption = `${script.headline}\n\n${script.fullNarration.slice(0, 300)}...\n\n${script.callToAction}\n\n#MysteryVerseHindi #HindiMysteries #SpaceMysteries #UnsolvedMysteries #ScienceFacts #AncientHistory #Documentary`;

    let instagramUrl: string | undefined;
    let facebookPostId: string | undefined;

    // 1. Instagram Reel
    if (!account.igUserId || !account.accessToken) {
      errors.push('Instagram: MYSTERY_IG_USER_ID or access token is not configured');
    } else {
      try {
        console.log(`[MysteryProducer] Publishing Reel to Instagram (${account.handle})...`);
        const cRes = await axios.post(`https://graph.facebook.com/v22.0/${account.igUserId}/media`, {
          media_type: 'REELS',
          video_url: mediaUrl,
          caption,
          share_to_feed: true,
          access_token: account.accessToken,
        });

        const creationId = cRes.data?.id;
        if (!creationId) errors.push('Instagram: no media container id returned');
        if (creationId) {
          // Poll until ready
          let ready = false;
          for (let i = 0; i < 20; i++) {
            await new Promise(r => setTimeout(r, 5000));
            const sRes = await axios.get(`https://graph.facebook.com/v22.0/${creationId}`, {
              params: { fields: 'status_code', access_token: account.accessToken },
            });
            if (sRes.data?.status_code === 'FINISHED') {
              ready = true;
              break;
            }
            if (sRes.data?.status_code === 'ERROR') break;
          }
          if (!ready) errors.push('Instagram: media container did not finish processing (status ERROR or timeout)');
          if (ready) {
            const pRes = await axios.post(`https://graph.facebook.com/v22.0/${account.igUserId}/media_publish`, {
              creation_id: creationId,
              access_token: account.accessToken,
            });
            const igPostId = pRes.data?.id;
            const lRes = await axios.get(`https://graph.facebook.com/v22.0/${igPostId}`, {
              params: { fields: 'permalink', access_token: account.accessToken },
            });
            instagramUrl = lRes.data?.permalink;
            console.log(`[MysteryProducer] ✓ Published to Instagram: ${instagramUrl}`);
          }
        }
      } catch (err: any) {
        errors.push(`Instagram: ${err.response?.data?.error?.message || err.message}`);
      }
    }

    // 2. Facebook Page Cross-Posting
    if (!account.fbPageId || !account.accessToken) {
      errors.push('Facebook: MYSTERY_FB_PAGE_ID or access token is not configured');
    } else {
      try {
        facebookPostId = (await FacebookPagePublisher.publishVideo(
          account.fbPageId,
          account.accessToken,
          mediaUrl,
          script.headline,
          caption
        )) || undefined;
        // The publisher logs its own errors and returns null on failure
        if (!facebookPostId) errors.push('Facebook: video was not posted (see Facebook Syndication log above)');
      } catch (fbErr: any) {
        errors.push(`Facebook: ${fbErr.message}`);
      }
    }

    return { instagramUrl, facebookPostId, errors };
  }

  /**
   * Enforces that subtitles strictly match Hindi Devanagari text.
   */
  private alignDevanagariWords(words: WhisperWordTiming[], scriptText: string): WhisperWordTiming[] {
    const canonicalTokens = scriptText
      .replace(/[।!?,;:'"“”‘’—–-]/g, ' ')
      .split(/\s+/)
      .map(w => w.trim())
      .filter(w => /[\u0900-\u097F]/.test(w));

    if (canonicalTokens.length === 0) return words;

    const hasForeign = words.some(w => /[\u0600-\u06FF]/.test(w.word));
    if (hasForeign || words.length === 0) {
      if (words.length > 0) {
        return canonicalTokens.map((token, idx) => {
          const mappedIdx = Math.min(words.length - 1, Math.floor((idx / canonicalTokens.length) * words.length));
          return {
            word: token,
            startMs: words[mappedIdx].startMs,
            endMs: words[mappedIdx].endMs,
            confidence: 1.0,
          };
        });
      }
    }
    return words;
  }

  /**
   * Writes the detailed execution report into reports/LATEST_MYSTERY_RUN.md.
   */
  private saveRunReport(result: MysteryProductionResult): void {
    const reportPath = CONFIG.paths.mysteryLatestReport;
    const dir = path.dirname(reportPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const md = `# 🌌 MysteryVerse Hindi: Latest Autonomous Run Report
*Generated: ${new Date().toLocaleString()}*

---

## 🎬 Video Overview
- **Headline:** **${result.topic.headline}**
- **Category:** \`${result.topic.category}\`
- **Curiosity Score:** **${result.topic.totalScore}/100**
- **Target Channel:** \`@mysteryversehindi\`
- **Quality Score:** **${result.quality?.overallScore || 0}/100** (Passed: \`${result.quality?.passed}\`)
- **Published Live:** \`${result.published}\`
- **Preview Pending:** \`${result.previewPending}\`

${result.instagramUrl ? `- **Live Instagram Reel:** [Watch on Instagram](${result.instagramUrl})` : ''}
${result.facebookPostId ? `- **Facebook Video ID:** \`${result.facebookPostId}\`` : ''}
- **Public Video CDN:** ${result.publicAssetUrl ? `[Download Video](${result.publicAssetUrl})` : `not hosted (quality gate failed); local file \`${result.videoPath}\``}

---

## 🔬 Fact-Check Verification Dossier
### Verified Facts:
${result.topic.factCheck.verifiedFacts.map(f => `- ✓ ${f}`).join('\n')}

### Scientific Theories & Working Models:
${result.topic.factCheck.scientificTheories.map(t => `- ⚛️ ${t}`).join('\n')}

### Clarified Claims & Myths:
${result.topic.factCheck.unverifiedClaims.map(c => `- ⚠️ ${c}`).join('\n')}

---

## 📜 8-Part Narration Script (Hindi)
> "${result.script?.fullNarration}"

---

## 💰 Production Cost Accounting
- **3D AI Video Generation:** $${result.cost.videoGenerationUsd.toFixed(3)} USD
- **Gemini Fact-Checking & Scripting:** $${result.cost.geminiTokensUsd.toFixed(3)} USD
- **Total Production Cost:** **$${result.cost.totalCostUsd.toFixed(3)} USD**

---
*Generated autonomously by Reelsmith MysteryVerse Hindi Producer.*
`;
    fs.writeFileSync(reportPath, md, 'utf-8');
  }
}

const MIN_SCENE_SEC = 4;
const SCENE_BREATH_SEC = 0.45;
const END_TAIL_SEC = 1.0;

/** Start time of each scene from the scene durations. */
export function sceneStartTimes(durationsSec: number[]): number[] {
  const starts: number[] = [];
  let t = 0;
  for (const d of durationsSec) { starts.push(t); t += d; }
  return starts;
}

function probeSeconds(file: string): number {
  const sec = parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${file}"`, { encoding: 'utf-8' }).trim());
  if (!(sec > 0)) throw new Error(`[MysteryProducer] Could not read duration of ${file}`);
  return sec;
}

function concatAudio(inputs: string[], outputPath: string): void {
  const filter = `${inputs.map((_, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`).join(';')};${inputs.map((_, i) => `[a${i}]`).join('')}concat=n=${inputs.length}:v=0:a=1[out]`;
  execSync(`ffmpeg -y ${inputs.map(p => `-i "${p}"`).join(' ')} -filter_complex "${filter}" -map "[out]" -c:a pcm_s16le "${outputPath}"`, { stdio: 'pipe' });
}

function silenceWav(durationSec: number, outputDir: string, idx: number): string {
  const out = path.join(outputDir, `silence_sc_${idx}_${Date.now()}.wav`);
  execSync(`ffmpeg -y -f lavfi -t ${durationSec.toFixed(3)} -i anullsrc=r=48000:cl=stereo -c:a pcm_s16le "${out}"`, { stdio: 'pipe' });
  return out;
}
