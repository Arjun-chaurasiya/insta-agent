import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { execSync } from 'child_process';
import { summarizeSemanticChecks } from '../src/story/animation-quality-gate.js';
import { MysteryDatabase } from '../src/reelsmith/mystery/mystery-database.js';
import { MysteryCalendar, WEEKLY_SCHEDULE } from '../src/reelsmith/mystery/mystery-calendar.js';
import { MysteryQualityGate } from '../src/reelsmith/mystery/mystery-quality-gate.js';
import { MysteryProducer } from '../src/reelsmith/mystery/mystery-producer.js';
import { CONFIG } from '../src/reelsmith/config.js';
import { isTransientGeminiError } from '../src/reelsmith/mystery/gemini-json.js';
import { buildSoundDesignFilter } from '../src/reelsmith/mystery/sound-design.js';
import { sceneStartTimes } from '../src/reelsmith/mystery/mystery-producer.js';
import { countWords, MAX_NARRATION_WORDS } from '../src/reelsmith/mystery/mystery-scriptwriter.js';
import { sarvamProsody, estimateWordTimings } from '../src/story/sarvam-tts.js';
import { AIVideoProviderRegistry } from '../src/story/ai-video-provider.js';
import { MysteryTopic, MysteryScript } from '../src/reelsmith/mystery/types.js';

async function runMysteryVerseTests() {
  console.log(`\n============================================================`);
  console.log(`   🌌 RUNNING MYSTERYVERSE HINDI VERIFICATION SUITE`);
  console.log(`============================================================\n`);

  // --- Test 1: Configuration & Channel Setup ---
  console.log('[Test 1] Testing MysteryVerse Channel Configuration...');
  assert(CONFIG.accounts.mystery.name === 'MysteryVerse Hindi', 'Channel name is MysteryVerse Hindi');
  assert(CONFIG.accounts.mystery.handle.includes('myste'), 'Handle is configured');
  assert(CONFIG.accounts.mystery.voice === 'hi-IN-SwaraNeural', 'Default voice is the soft female hi-IN-SwaraNeural');
  console.log('  ✓ PASS: MysteryVerse configuration verified.');

  // --- Test 2: Persistent Content Database & Duplicate Prevention ---
  console.log('[Test 2] Testing Mystery Database & Duplicate Topic Prevention...');
  const db = new MysteryDatabase();
  const initialData = db.getDatabase();
  assert(typeof initialData.channelMode === 'string', 'Channel mode is stored in DB');
  assert(Array.isArray(initialData.publishedTopics), 'Published topics list exists');

  // Test Duplicate Detection
  const testTitle = 'क्या ब्लैक होल इंसान को जिंदा निगल सकता है?';
  db.recordPublishedTopic(
    {
      id: 'test_top_1',
      title: testTitle,
      headline: testTitle,
      category: 'SPACE',
      curiosityScore: 95,
      audienceRelevanceScore: 90,
      uniquenessScore: 90,
      factualReliabilityScore: 95,
      storytellingPotentialScore: 90,
      visualGenerationScore: 90,
      trendRelevanceScore: 85,
      totalScore: 92,
      hookConcept: testTitle,
      whyItStopsTheScroll: 'High curiosity',
      factCheck: {
        verifiedFacts: ['Black holes possess intense gravitational pull'],
        scientificTheories: ['Spaghettification'],
        historicalInterpretations: [],
        unverifiedClaims: [],
        speculation: [],
      },
      citations: ['NASA'],
      status: 'PUBLISHED',
      discoveredAt: new Date().toISOString(),
    },
    {
      cost: { videoGenerationUsd: 0.60, geminiTokensUsd: 0.005, ttsSynthesisUsd: 0, totalCostUsd: 0.605, currency: 'USD', timestamp: new Date().toISOString() },
      qualityScore: 92,
    }
  );

  assert(db.isDuplicateTopic('क्या ब्लैक होल इंसान को जिंदा निगल सकता है?'), 'Identifies exact duplicate topic');
  assert(db.isDuplicateTopic('ब्लैक होल इंसान को निगल सकता है'), 'Identifies high similarity duplicate topic');
  assert(!db.isDuplicateTopic('Mariana Trench Abyssal Discovery 2026'), 'Allows non-duplicate topic');
  console.log('  ✓ PASS: Persistent database and duplicate prevention verified.');

  // --- Test 3: Channel Mode Toggle ---
  console.log('[Test 3] Testing Channel Mode (APPROVAL vs AUTOPILOT)...');
  db.setChannelMode('APPROVAL');
  assert(db.getChannelMode() === 'APPROVAL', 'Channel mode successfully set to APPROVAL');
  db.setChannelMode('AUTOPILOT');
  assert(db.getChannelMode() === 'AUTOPILOT', 'Channel mode successfully set to AUTOPILOT');
  console.log('  ✓ PASS: Mode toggle verified.');

  // --- Test 4: 7-Day Category Calendar Distribution ---
  console.log('[Test 4] Testing 7-Day Content Rotation Calendar...');
  const calendar = new MysteryCalendar();
  assert(WEEKLY_SCHEDULE.length === 7, 'Calendar has exactly 7 days mapped');
  
  // Verify specific days
  const monday = new Date('2026-12-14T12:00:00Z'); // 2026-12-14 is Monday
  assert(calendar.getCategoryForDate(monday) === 'SPACE', 'Monday maps to SPACE mysteries');

  const plans = calendar.generateSevenDayPlan();
  assert(plans.length === 7, 'Generates full 7-day schedule');
  assert(fs.existsSync(CONFIG.paths.mysteryCalendarFile), 'Exports MYSTERY_CONTENT_CALENDAR.md');
  console.log('  ✓ PASS: 7-Day calendar rotation verified.');

  // --- Test 5: Quality Gate Evaluation ---
  console.log('[Test 5] Testing Mystery Quality Gate Evaluator...');
  const qGate = new MysteryQualityGate();
  const mockScript: MysteryScript = {
    topicId: 'top_1',
    headline: 'ब्लैक होल का रहस्य',
    category: 'SPACE',
    hook: 'क्या ब्लैक होल में समय रुक जाता है?',
    mysteryIntro: 'वैज्ञानिक मानते हैं...',
    contextBackground: '1915 में आइंस्टीन ने...',
    interestingFacts: ['अत्यधिक गुरुत्वाकर्षण'],
    suspenseDevelopment: 'घटना क्षितिज पर क्या होता है?',
    scientificOrHistoricalExplanation: 'भौतिकी के नियम...',
    satisfyingConclusion: 'यही ब्रह्मांड का सबसे बड़ा रहस्य है।',
    callToAction: 'क्या आप ब्लैक होल में जाना चाहेंगे? कमेंट करें!',
    fullNarration: 'क्या ब्लैक होल में समय रुक जाता है? अत्यधिक गुरुत्वाकर्षण के कारण प्रकाश भी वापस नहीं लौट सकता। वैज्ञानिक मानते हैं कि इवेंट होराइजन पर समय की गति धीमी हो जाती है। यही ब्रह्मांड का सबसे बड़ा रहस्य है। क्या आप ब्लैक होल में जाना चाहेंगे? कमेंट करें!',
    scenes: [],
    targetDurationSec: 50,
  };

  // Test missing video rejection
  const report = qGate.evaluate('/tmp/non_existent.mp4', '/tmp/non_existent.wav', mockScript, []);
  assert(!report.passed, 'Rejects missing media');
  assert(report.failingComponents.includes('video_render_missing'), 'Flags missing video');
  assert(report.failingComponents.includes('audio_file_missing_or_silent'), 'Flags missing audio');
  console.log('  ✓ PASS: Quality gate safeguards verified.');

  // --- Test 6: Cost Report Generation ---
  console.log('[Test 6] Testing Cost-Aware Reporting & Dashboard...');
  db.updateCostReport();
  assert(fs.existsSync(CONFIG.paths.mysteryCostReportFile), 'Generates MYSTERY_COST_REPORT.md');
  const reportContent = fs.readFileSync(CONFIG.paths.mysteryCostReportFile, 'utf-8');
  assert(reportContent.includes('MysteryVerse Hindi'), 'Cost report contains channel branding');
  assert(reportContent.includes('Cumulative Production Expenditure'), 'Cost report tracks expenditure');
  console.log('  ✓ PASS: Cost tracking dashboard verified.');

  // --- Test 7: Producer Instantiation & Interface ---
  console.log('[Test 7] Testing MysteryProducer Engine Interface...');
  const producer = new MysteryProducer();
  assert(typeof producer.produceReel === 'function', 'MysteryProducer exposes produceReel');
  console.log('  ✓ PASS: MysteryProducer engine verified.');

  // --- Test 8: Gemini retry rule (a 503 overload must be retried, not end the run) ---
  console.log('[Test 8] Testing Gemini transient-error classification...');
  assert(isTransientGeminiError({ response: { status: 503 } }), '503 overload is retried');
  assert(isTransientGeminiError({ response: { status: 429 } }), '429 rate limit is retried');
  assert(isTransientGeminiError({ code: 'ECONNABORTED' }), 'Timeout without a response is retried');
  assert(!isTransientGeminiError({ response: { status: 400 } }), '400 bad request is not retried');
  console.log('  ✓ PASS: Gemini retry rule verified.');

  // --- Test 9: Scene timing, sound design and narration budget ---
  console.log('[Test 9] Testing scene timing, sound design graph and narration word budget...');
  assert.deepStrictEqual(sceneStartTimes([4.5, 6, 3]), [0, 4.5, 10.5], 'Scene starts accumulate scene durations');
  const graph = buildSoundDesignFilter([0, 4.5, 10.5], 14);
  assert((graph.match(/anoisesrc/g) || []).length === 2, 'One whoosh per scene cut (2 cuts)');
  assert(graph.includes('adelay=delays=4050:all=1'), 'Whoosh is centred on the 4.5s cut');
  assert(graph.includes('sidechaincompress') && graph.includes('amix=inputs=5'), 'Ambience is ducked and voice, ambience, boom and 2 whooshes are mixed');
  assert(countWords('यह एक   छोटा वाक्य है। 25 करोड़!') === 7, 'Hindi word count ignores extra spaces and punctuation');
  assert(MAX_NARRATION_WORDS <= 120, 'Narration budget fits a ~50s reel');
  console.log('  ✓ PASS: Scene timing, sound design and word budget verified.');

  // --- Test 10: Sarvam Bulbul request mapping ---
  console.log('[Test 10] Testing Sarvam prosody mapping and estimated word timings...');
  for (const e of ['rahasya', 'aashcharya', 'dar', 'dukh', 'khushi'] as const) {
    const p = sarvamProsody(e);
    assert(p.pace >= 0.5 && p.pace <= 2 && p.pitch >= -0.5 && p.pitch <= 0.5 && p.loudness >= 0.1 && p.loudness <= 2.5, `Sarvam prosody for ${e} stays inside the API ranges`);
  }
  assert(sarvamProsody('rahasya').pace < sarvamProsody('aashcharya').pace, 'Mystery is spoken slower than wonder');
  const est = estimateWordTimings('अंतरिक्ष में एक विशाल खालीपन है।', 3);
  assert(est.length === 6 && est[0].startMs === 0 && Math.abs(est[5].endMs - 3000) <= 1, 'Estimated words cover the whole clip');
  assert(est.every((w, i) => i === 0 || w.startMs >= est[i - 1].endMs - 1), 'Estimated words are in order');
  console.log('  ✓ PASS: Sarvam mapping verified.');

  // --- Test 11: Publish result is honest (fake token and ids, nothing can be posted) ---
  console.log('[Test 11] Testing that a failed publish is reported, never counted as published...');
  const acct = CONFIG.accounts.mystery as any;
  const saved = { igUserId: acct.igUserId, fbPageId: acct.fbPageId, accessToken: acct.accessToken };
  const fakeScript = { headline: 'परीक्षण', fullNarration: 'परीक्षण', callToAction: '' } as any;
  try {
    Object.assign(acct, { igUserId: '', fbPageId: '', accessToken: '' });
    const none = await (new MysteryProducer() as any).publishToSocial(fakeScript, 'https://example.invalid/video.mp4');
    assert(!none.instagramUrl && !none.facebookPostId && none.errors.length === 2, 'Missing credentials give two errors and no post');
    Object.assign(acct, { igUserId: '1', fbPageId: '1', accessToken: 'invalid-test-token' });
    const bad = await (new MysteryProducer() as any).publishToSocial(fakeScript, 'https://example.invalid/video.mp4');
    assert(!bad.instagramUrl && !bad.facebookPostId, 'A rejected token yields no post');
    assert(bad.errors.some((e: string) => e.startsWith('Instagram:')) && bad.errors.some((e: string) => e.startsWith('Facebook:')), 'Both platform failures are reported');
  } finally {
    Object.assign(acct, saved);
  }
  console.log('  ✓ PASS: Failed publishing is reported honestly.');

  // --- Test 12: Shot list (fake provider, no Veo call) ---
  console.log('[Test 12] Testing that a scene is cut from distinct shots with their own prompts and sound...');
  const shotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mv-shots-'));
  const calls: { prompt: string; anchor?: string; dur: number }[] = [];
  const fakeProvider = {
    name: 'Fake Provider', maxClipSec: 8, isConfigured: () => true,
    async generateSceneVideo(req: any, dir: string) {
      calls.push({ prompt: req.prompt, anchor: req.anchorKeyframePath, dur: req.durationSec });
      const out = path.join(dir, `fake_${calls.length}.mp4`);
      execSync(`ffmpeg -v error -y -f lavfi -i "testsrc2=size=540x960:rate=24" -f lavfi -i "sine=f=${200 * calls.length}" -t 6 -shortest -pix_fmt yuv420p -c:a aac "${out}"`);
      return { providerName: 'Fake Provider', videoUrl: out, localPath: out, durationSec: 6, estimatedCostUsd: 0 };
    },
  };
  const shotPrompts = ['Wide shot: a probe drifts into a void', 'Medium shot: its dish turns', 'Close-up: a red light blinks'];
  const footage = await (new AIVideoProviderRegistry() as any).footageFrom(fakeProvider, {
    sceneIndex: 0, prompt: 'fallback', durationSec: 13.5, aspectRatio: '9:16', characterBible: { characters: [] },
    generateAudio: true, shotPrompts,
  }, shotDir);
  assert.deepStrictEqual(calls.map(c => c.prompt), shotPrompts, 'Each shot is generated from its own prompt');
  assert(calls.every(c => !c.anchor), 'Shots are fresh generations, not chained from the previous last frame');
  assert(Math.abs(calls[0].dur - 4.5) < 0.01, 'Scene time is split evenly across the shots');
  const fDur = parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${footage.localPath}"`, { encoding: 'utf-8' }));
  const aDur = parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${footage.ambiencePath}"`, { encoding: 'utf-8' }));
  assert(Math.abs(fDur - 13.5) < 0.1 && Math.abs(aDur - 13.5) < 0.05, `Scene footage (${fDur}s) and its sound (${aDur}s) match the 13.5s scene`);
  fs.rmSync(shotDir, { recursive: true, force: true });
  console.log('  ✓ PASS: Shot list verified.');
  // --- Test 13: Semantic check never invents a score ---
  console.log('[Test 13] Testing semantic outcome when no scene was evaluated...');
  const notRun = summarizeSemanticChecks(3, [], 'GEMINI_API_KEY not set');
  assert(notRun.score === null, 'No evaluated scenes gives no score');
  assert(notRun.failure === 'Semantic check did not run (GEMINI_API_KEY not set).', 'Zero evaluated scenes is a failure reason');
  assert(summarizeSemanticChecks(0, [], 'x').failure === undefined, 'No scenes requested is not a failure');
  const realCheck = (score: number) => ({ sceneIndex: 0, spokenNarration: '', intendedAction: '', isVisuallyConsistent: score >= 60, score, reasoning: '' });
  assert.deepStrictEqual(summarizeSemanticChecks(2, [realCheck(70), realCheck(90)], 'x'), { score: 80 }, 'Score averages real checks only');
  assert(summarizeSemanticChecks(1, [realCheck(40)], 'x').failure?.includes('too low'), 'Score below 60 fails');
  console.log('  ✓ PASS: Semantic outcome verified.');

  // --- Test 14: Mystery gate rejects a still frame held on screen ---
  console.log('[Test 14] Testing Mystery Quality Gate motion check on a still-frame video...');
  const stillDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystery_still_'));
  try {
    const noisePng = path.join(stillDir, 'noise.png');
    const stillMp4 = path.join(stillDir, 'still.mp4');
    // A noise frame keeps the file above the gate's 100KB "missing render" floor so the motion check runs
    execSync(`ffmpeg -y -v error -f lavfi -i "color=c=gray:s=1080x1920,noise=alls=80" -frames:v 1 "${noisePng}"`);
    execSync(`ffmpeg -y -v error -loop 1 -i "${noisePng}" -f lavfi -i anullsrc=r=48000:cl=stereo -t 6 -r 30 -c:v libx264 -pix_fmt yuv420p -c:a aac "${stillMp4}"`);
    const stillReport = new MysteryQualityGate().evaluate(stillMp4, stillMp4, mockScript, [{ word: 'रहस्य', startMs: 0, endMs: 500, confidence: 1 }]);
    assert(stillReport.passed === false, 'Still-frame video fails the gate');
    assert(stillReport.failingComponents.includes('frozen_footage'), 'Frozen footage is a failing component');
    assert(stillReport.failingComponents.includes('video_motion_too_low'), 'Low motion is a failing component');
  } finally {
    fs.rmSync(stillDir, { recursive: true, force: true });
  }
  console.log('  ✓ PASS: Still-frame video rejected.');

  console.log(`\n============================================================`);
  console.log(`   🎉 ALL MYSTERYVERSE HINDI TESTS PASSED (14/14)`);
  console.log(`============================================================\n`);
}

runMysteryVerseTests().catch(err => {
  console.error('MysteryVerse Test Suite Error:', err);
  process.exit(1);
});
