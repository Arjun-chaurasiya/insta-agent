import * as fs from 'fs';
import { execSync } from 'child_process';
import { CONFIG } from '../src/reelsmith/config.js';
import { evaluateContentHook } from '../src/reelsmith/analyzer/hook-evaluator.js';
import { factCheckClaim } from '../src/reelsmith/research/fact-checker.js';
import { generateHookMatrix } from '../src/reelsmith/research/hook-matrix.js';
import { RepoImprover } from '../src/reelsmith/devops/repo-improver.js';
import { createDashboardServer } from '../src/reelsmith/dashboard/server.js';
import { MultiPromptDirector } from '../src/reelsmith/engine/multi-prompt-director.js';
import { WorkflowHealer, isHealerEditablePath } from '../src/reelsmith/devops/workflow-healer.js';
import { generateCharacterBible } from '../src/story/character-bible.js';
import { SpeechAligner } from '../src/story/speech-aligner.js';
import { fitFootageToDuration, probeVideo, normalizeHindiTextForTTS, VOICE_MASTER_AF, emotionForScene, splitHindiSentences } from '../src/story/footage.js';
import { AIVideoProviderRegistry, buildCinematicScenePrompt, buildKeyframePrompt, buildNegativePrompt, colourName, veoDurationSeconds, VISUAL_STYLES } from '../src/story/ai-video-provider.js';
import { AnimationQualityGate, analyzeMotion } from '../src/story/animation-quality-gate.js';
import { StoryAnalyzer } from '../src/story/story-analyzer.js';
import { MultiCharacterRenderer } from '../src/story/multi-character-renderer.js';
import { sanitizeAndParseJson, createFallbackStoryScript, findNextPendingRamayanaStory, distributeNarrationIntoScenes } from '../src/story-agent.js';
import { ReelDeconstructor } from '../src/reelsmith/research/reel-deconstructor.js';
import { TrendSynthesizer } from '../src/reelsmith/engine/trend-synthesizer.js';
import { TelegramViralBot, autoDetectChannel, escapeHtml } from '../src/reelsmith/bot/telegram-bot.js';
import { formatImproverReport } from '../src/reelsmith/growth/telegram-report.js';
import { WhisperAligner } from '../src/story/whisper-aligner.js';
import { RemotionReelRenderer } from '../src/remotion/renderer.js';
import { CodeEngineer, redactSecrets } from '../src/reelsmith/bot/code-engineer.js';
import { GitHubAssetHost } from '../src/reelsmith/syndication/github-asset-host.js';

async function runReelsmithTests() {
  console.log(`\n============================================================`);
  console.log(`   🧪 RUNNING REELSMITH 5-PHASE COMPREHENSIVE TEST SUITE`);
  console.log(`============================================================\n`);

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`  ✓ PASS: ${testName}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${testName}`);
      failed++;
    }
  }

  // --- Test 1: Configuration ---
  console.log('[Phase 1] Testing Configuration & Account Target Bindings...');
  assert(Boolean(CONFIG.accounts.tech.igUserId), 'Tech IG Account ID is configured');
  assert(Boolean(CONFIG.accounts.story.igUserId), 'Story IG Account ID is configured');
  assert(CONFIG.meta.apiVersion === 'v22.0', 'Meta Graph API version is v22.0');

  // --- Test 2: Hook Evaluator ---
  console.log('\n[Phase 1] Testing AI Hook Evaluator & Retention Scoring...');
  try {
    const hookEval = await evaluateContentHook(
      'Nobody realized this AI tool is automating 80% of routine corporate reports.',
      'AI Tool Automates Reports'
    );
    assert(typeof hookEval.hookScore === 'number' && hookEval.hookScore >= 0, 'Hook score is a valid number');
    assert(['HIGH', 'MEDIUM', 'LOW'].includes(hookEval.retentionPrediction), 'Retention prediction is valid');
    assert(hookEval.suggestedAlternativeHooks.length >= 2, 'Alternative hooks generated');
  } catch (err: any) {
    assert(false, `Hook Evaluator threw error: ${err.message}`);
  }

  // --- Test 3: Fact-Checker ---
  console.log('\n[Phase 2] Testing Fact-Checker Verification Rubrics...');
  try {
    const factResult = await factCheckClaim(
      'OpenAI announced new model architectures with advanced reasoning capabilities.',
      'AI breakthroughs'
    );
    assert(typeof factResult.isVerified === 'boolean', 'isVerified is boolean');
    assert(factResult.confidenceScore > 50, 'Confidence score calculated');
    assert(Boolean(factResult.verdict), 'Verdict returned');
  } catch (err: any) {
    assert(false, `Fact-checker threw error: ${err.message}`);
  }

  // --- Test 4: Hook Matrix Generator ---
  console.log('\n[Phase 2] Testing Viral Hook Matrix (3 Competing A/B Hooks)...');
  try {
    const matrix = await generateHookMatrix('NextGen Autonomous Agents', 'AI models performing multi-step workflows');
    assert(matrix.allVariants.length === 3, 'Generates 3 distinct hook variations');
    assert(Boolean(matrix.recommendedBestHook), 'Identifies recommended best hook');
    assert(matrix.recommendedBestHook.predictedRetentionScore > 0, 'Predicted retention score is positive');
  } catch (err: any) {
    assert(false, `Hook matrix threw error: ${err.message}`);
  }

  // --- Test 5: Multi-Prompt Video & Audio Director ---
  console.log('\n[Phase 3] Testing Multi-Prompt Production Pipeline (4-Stage Reasoning)...');
  try {
    const director = new MultiPromptDirector();
    const pkg = await director.createProductionPackage(
      'AI Code Assistants Breakthrough',
      ['Developers reporting 40% faster sprints', 'Corporate commute discussions'],
      'TECH_MEME_CHANNEL'
    );
    assert(Boolean(pkg.psychology.coreEmotion), 'Stage 1: Audience psychology extracted');
    assert(Boolean(pkg.script.patternInterruptHook), 'Stage 2: Script with pattern interrupt hook generated');
    assert(pkg.scenes.length === 3, 'Stage 3: 3 audio-synced scenes designed');
    assert(pkg.retentionScore >= 75, 'Stage 4: Algorithmic retention score verified');
  } catch (err: any) {
    assert(false, `Multi-prompt director threw error: ${err.message}`);
  }

  // --- Test 6: DevOps Repository Improver ---
  console.log('\n[Phase 4] Testing DevOps Self-Improver & Health Auditor...');
  try {
    const improver = new RepoImprover();
    const audit = improver.runAudit();
    assert(typeof audit.healthy === 'boolean', 'Repo health audit returns boolean status');
    assert(Array.isArray(audit.issuesFound), 'Issues found is an array');
  } catch (err: any) {
    assert(false, `DevOps audit threw error: ${err.message}`);
  }

  // --- Test 7: Dashboard Server Routes ---
  console.log('\n[Phase 5] Testing Web Dashboard Express Server Initialization...');
  try {
    const app = createDashboardServer();
    assert(typeof app.listen === 'function', 'Express app created with valid listener');
  } catch (err: any) {
    assert(false, `Dashboard server threw error: ${err.message}`);
  }

  // --- Test 8: Autonomous Workflow Healer & SRE Self-Repair ---
  console.log('\n[Phase 6] Testing Autonomous Workflow Healer & Self-Repair Agent...');
  try {
    const healer = new WorkflowHealer();
    const sampleLog = `
      Run npm run start:story
      Generating Hindi voiceover using hi-IN-SwaraNeural...
      Voiceover saved: /tmp/audio.mp3
      Composing multi-scene Reel with audio-synced text pop-in & zoom motion...
      /bin/sh: 1: ffprobe: not found
      Error in Story Agent: Command failed: ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "/tmp/audio.mp3"
      /bin/sh: 1: ffprobe: not found
      Error: Process completed with exit code 1.
    `;
    const snippet = healer.extractErrorSnippet(sampleLog);
    assert(snippet.includes('ffprobe: not found'), 'Extracts critical error from raw runner logs');
    assert(snippet.includes('exit code 1'), 'Isolates process exit failure');
    assert(typeof healer.validateWorkspace === 'function', 'Validation gate method exists');
    assert(Array.isArray(healer.getHealedRunIds()), 'Healed runs list is an array');
    const stateFile = '.github/healer_state.json';
    const savedState = fs.existsSync(stateFile) ? fs.readFileSync(stateFile, 'utf-8') : null;
    healer.markRunHealed(999999999);
    assert(healer.getHealedRunIds().includes(999999999), 'Marks run as healed in tracking registry');
    // Restore so the test never leaves a fake run ID in the real committed state file
    if (savedState === null) fs.unlinkSync(stateFile); else fs.writeFileSync(stateFile, savedState);
    assert(!healer.isTransientFailure('2026-12-09T03:19:56.9429440Z   ✗ FAIL: Whisper model missing\n2026-12-09T03:19:58.6423534Z Temporarily overriding HOME=/tmp/x'), 'Timestamps and checkout boilerplate are not treated as transient errors');
    assert(healer.isTransientFailure('2026-12-09T03:19:56.1Z Error: Request failed with status code 503'), 'Real HTTP 503 is treated as transient');
    assert(healer.isTransientFailure('Error: 429 Too Many Requests'), 'Rate limiting is treated as transient');
  } catch (err: any) {
    assert(false, `Workflow Healer threw error: ${err.message}`);
  }

  // --- Test 9: Character Bible Consistency ---
  console.log('\n[Phase 7] Testing True AI Video Architecture: Character Bible, Audio Sync & Quality Gate...');
  try {
    const bible = await generateCharacterBible({
      title: 'दो चतुर भाई',
      description: 'गाँव में रहने वाले दो सगे भाइयों की सीख देने वाली कहानी',
    });
    assert(bible.characters.length >= 1, 'Character Bible generates at least 1 protagonist');
    assert(typeof bible.consistentPromptPrefix === 'string', 'Consistent prompt prefix generated');
    assert(typeof bible.artStyle === 'string', 'Art style specified');
  } catch (err: any) {
    assert(false, `Character Bible generation threw error: ${err.message}`);
  }

  // --- Test 10: Speech Aligner Word Boundaries ---
  try {
    const aligner = new SpeechAligner('hi-IN-SwaraNeural');
    assert(typeof aligner.generateAlignedSpeech === 'function', 'Speech aligner generateAlignedSpeech exists');
    assert(typeof aligner.generateSentenceAudio === 'function', 'Speech aligner generateSentenceAudio exists');
  } catch (err: any) {
    assert(false, `Speech Aligner threw error: ${err.message}`);
  }

  // --- Test 10b: Video prompt composition ---
  try {
    const bible: any = {
      storyTheme: 'village', artStyle: '3D', negativePrompt: 'scary',
      consistentPromptPrefix: `${VISUAL_STYLES.STORY}, 9:16 vertical smartphone aspect ratio`,
      characters: [{ id: 'c1', name: 'Raju', gender: 'MALE', ageGroup: 'CHILD', species: 'HUMAN',
        appearance: { skinTone: '#fed7aa', hairStyle: 'short hair' }, clothing: { outfit: 'kurta', primaryColor: '#ea580c', secondaryColor: 'gold' } }],
    };
    const req: any = { sceneIndex: 0, prompt: 'Raju runs through a field, 9:16 vertical format', characterBible: bible, durationSec: 7, aspectRatio: '9:16' };
    const p = buildCinematicScenePrompt(req);
    assert((p.match(/9:16/g) || []).length === 1, 'Video prompt states aspect ratio exactly once');
    assert(p.includes('No on-screen text'), 'Video prompt carries no-text rule');
    assert(p.includes('saffron orange') && !p.includes('#ea580c'), 'Hex colours become colour names');
    assert(p.includes('Camera:') && p.includes('lip') === false, 'Default camera added, no lip-sync filler');
    assert(buildKeyframePrompt(req).includes('Raju (male child human'), 'Keyframe prompt keeps the character anchor');
    assert(buildKeyframePrompt({ ...req, prompt: 'x'.repeat(5000) + ' end' }).length <= 700, 'Keyframe prompt is capped for URL use');
    assert(!buildCinematicScenePrompt({ ...req, characterBible: { ...bible, characters: [] } }).includes('Cast'), 'No cast line when scene has no characters');
    assert(buildNegativePrompt(req).startsWith('scary') && buildNegativePrompt(req).includes('subtitles'), 'Negative prompt merges specific + base text guard');
    assert(colourName('deep saffron', 'x') === 'deep saffron', 'Named colours pass through');
    assert(veoDurationSeconds(5) === 6 && veoDurationSeconds(7) === 8 && veoDurationSeconds(12) === 8 && veoDurationSeconds(3) === 4, 'Veo duration rounds up to 4/6/8');

    // Footage fitting: low-fps, low-res AI shots become exact-length 1080x1920@30 continuous video
    const fDir = '/tmp/reelsmith-footage-test';
    fs.mkdirSync(fDir, { recursive: true });
    const shotA = `${fDir}/a.mp4`, shotB = `${fDir}/b.mp4`;
    execSync(`ffmpeg -y -f lavfi -i testsrc=size=480x848:rate=16:duration=2 -pix_fmt yuv420p "${shotA}"`, { stdio: 'pipe' });
    execSync(`ffmpeg -y -f lavfi -i testsrc2=size=720x1280:rate=24:duration=2 -pix_fmt yuv420p "${shotB}"`, { stdio: 'pipe' });
    const fitted = fitFootageToDuration([shotA, shotB], 4.5, `${fDir}/fit.mp4`);
    const fp = probeVideo(fitted);
    const dims = execSync(`ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "${fitted}"`, { encoding: 'utf-8' }).trim();
    assert(dims === '1080,1920' && Math.round(fp.fps) === 30, 'Fitted footage is 1080x1920 @30fps');
    assert(Math.abs(fp.durationSec - 4.5) < 0.1, 'Slightly short shots are slowed (<=1.3x) to exact duration');
    const looped = probeVideo(fitFootageToDuration([shotA], 5, `${fDir}/loop.mp4`));
    assert(Math.abs(looped.durationSec - 5) < 0.1, 'Very short footage still fills the exact scene duration');
    fs.rmSync(fDir, { recursive: true, force: true });
  } catch (err: any) {
    assert(false, `Video prompt composition threw error: ${err.message}`);
  }

  // --- Test 11: AI Video Provider Registry & Refusal to Slide ---
  try {
    const registry = new AIVideoProviderRegistry();
    const providers = registry.getAvailableProviders();
    assert(Array.isArray(providers), 'Provider registry returns list of providers');

    // Verify strict refusal if unconfigured
    if (providers.length === 0) {
      let threwExpectedError = false;
      try {
        await registry.generateWithFallback(
          {
            sceneIndex: 0,
            prompt: 'test',
            characterBible: {
              storyTheme: 'village',
              artStyle: '2D cartoon',
              characters: [],
              consistentPromptPrefix: '',
              negativePrompt: '',
            },
            durationSec: 3,
            aspectRatio: '9:16',
          },
          '/tmp'
        );
      } catch (e: any) {
        threwExpectedError = e.message.includes('NO AI VIDEO GENERATION PROVIDER CONFIGURED');
      }
      assert(threwExpectedError, 'Strict Refusal: Throws error when no AI video provider is configured instead of making slideshows');
    }
  } catch (err: any) {
    assert(false, `AI Video Provider Registry threw error: ${err.message}`);
  }

  // --- Test 12: Animation Quality Gate ---
  try {
    const nonExistentValidation = await AnimationQualityGate.validateVideo('/tmp/non_existent_video_123.mp4', '/tmp');
    assert(nonExistentValidation.isValid === false, 'Quality gate rejects missing files');
    assert(nonExistentValidation.isRealAnimation === false, 'Rejects unverified animations');

    // 12b: Rejects static slideshow / stationary video
    const staticTestPath = '/tmp/test_static_gate.mp4';
    execSync(`ffmpeg -y -f lavfi -i color=c=blue:s=1080x1920:d=1.5 -f lavfi -i anullsrc=r=44100:cl=stereo -t 1.5 "${staticTestPath}"`, { stdio: 'ignore' });
    const staticValidation = await AnimationQualityGate.validateVideo(staticTestPath, '/tmp', 2);
    assert(staticValidation.isValid === false, 'Quality gate rejects static slide video');
    assert(staticValidation.isRealAnimation === false, 'Flags static slide video as non-animated');
    assert(staticValidation.motionScore === 0, 'Scores 0.0% motion on stationary video');
    try { if (fs.existsSync(staticTestPath)) fs.unlinkSync(staticTestPath); } catch (_) {}

    // 12c: Accepts verified multi-character animated clip
    const animTestAudio = '/tmp/test_anim_gate_audio.mp3';
    const animTestClip = '/tmp/test_anim_gate_clip.mp4';
    execSync(`ffmpeg -y -f lavfi -i anullsrc=r=44100:cl=stereo -t 1.5 "${animTestAudio}"`, { stdio: 'ignore' });

    const storyData = { title: 'जंगल का स्कूल', description: 'शिक्षाप्रद कहानी' };
    const storyPkg = StoryAnalyzer.createFallbackAnalysis(storyData);
    const scriptStub = {
      hindiTitle: 'जंगल का स्कूल',
      partLabel: 'भाग 1',
      isMultiPart: false,
      partNumber: 1,
      moral: 'ज्ञान ही सबसे बड़ी ताकत है।',
      ctaMessage: 'फॉलो करें: @kahanikiduniya58',
      hashtags: '#Kahani',
    };

    await MultiCharacterRenderer.renderMultiCharacterSceneClip(
      storyPkg.scenes[0],
      storyPkg.characters,
      scriptStub as any,
      animTestAudio,
      1.5,
      animTestClip,
      '/tmp'
    );

    const animValidation = await AnimationQualityGate.validateVideo(animTestClip, '/tmp', storyPkg.characters.length);
    assert(animValidation.isValid === true, 'Quality gate passes verified multi-character animation clip');
    assert(animValidation.isRealAnimation === true, 'Identifies real character animation');
    assert(animValidation.detectedCharacterRegions >= 2, 'Detects both character regions in 2-character scene');
    assert(animValidation.motionScore > 0.05, 'Measures strong character motion (>5%)');

    try {
      if (fs.existsSync(animTestAudio)) fs.unlinkSync(animTestAudio);
      if (fs.existsSync(animTestClip)) fs.unlinkSync(animTestClip);
    } catch (_) {}

    // 12d: Resilient JSON Sanitization & Recovery
    const rawFencedJson = "```json\n{\n  \"hindiTitle\": \"जंगल का स्कूल\",\n  \"scenes\": [\"द१\", \"द२\", ],\n}\n```";
    const parsedObj = sanitizeAndParseJson<any>(rawFencedJson);
    assert(parsedObj.hindiTitle === 'जंगल का स्कूल', 'sanitizeAndParseJson strips markdown fences');
    assert(Array.isArray(parsedObj.scenes) && parsedObj.scenes.length === 2, 'sanitizeAndParseJson handles trailing commas');

    // 12e: Fallback Story Script Generation
    const fallbackScript = createFallbackStoryScript({
      id: 175,
      title: 'जंगल का स्कूल',
      slug: '175-jungle-ka-school',
      description: 'जानवरों के लिए एक अनोखा विद्यालय।',
      authors: 'Ketan Raut',
      illustrators: 'Ketan Raut',
      imageUrl: 'https://example.com/cover.jpg',
      publisher: 'Pratham Books'
    }, 1);
    assert(fallbackScript.hindiTitle.includes('जंगल का स्कूल'), 'Fallback script extracts title correctly');
    assert(fallbackScript.scenes.length === 4, 'Fallback script supplies exactly 4 scenes');
    assert(typeof fallbackScript.moral === 'string' && fallbackScript.moral.length > 5, 'Fallback script supplies valid moral');
  } catch (err: any) {
    assert(false, `Animation Quality Gate / Script test threw error: ${err.message}`);
  }

  // --- Test 13: Phase 8 - Story-Aware Multi-Character AI Animation Suite ---
  console.log('\n[Phase 8] Testing Story-Aware Multi-Character Architecture (1, 2, and 3-Character Stories)...');

  // Test A: 1-Character Story
  try {
    const story1Char = {
      title: 'पहाड़ पर अकेला मुसाफिर',
      description: 'एक अकेला युवक पहाड़ों की ऊंची चोटियों पर जाकर शांति और आत्मज्ञान की तलाश करता है।',
    };
    const pkg1 = StoryAnalyzer.createFallbackAnalysis(story1Char);
    assert(pkg1.characters.length >= 1, 'Test A: Extracts protagonist character profile');
    assert(typeof pkg1.scenes[0].headline === 'string', 'Test A: Generates structured scene headline');
    assert(pkg1.scenes[0].charactersPresent.length >= 1, 'Test A: Character assigned to scene');
  } catch (err: any) {
    assert(false, `Test A (1-character story) failed: ${err.message}`);
  }

  // Test B: 2-Character Story (Interactive Dialogue)
  try {
    const story2Char = {
      title: 'राहुल और नन्हा खरगोश',
      description: 'जंगल में राहुल एक नन्हे डरे हुए खरगोश से मिलता है और दोनों आपस में बात करके माँ को ढूंढते हैं।',
    };
    const pkg2 = StoryAnalyzer.createFallbackAnalysis(story2Char);
    assert(pkg2.characters.length === 2, 'Test B: Extracts exactly 2 characters (Rahul and Rabbit)');
    assert(pkg2.characters.some(c => c.species === 'HUMAN'), 'Test B: Human character present');
    assert(pkg2.characters.some(c => c.species === 'ANIMAL'), 'Test B: Animal character present');
    assert(pkg2.scenes[0].charactersPresent.length === 2, 'Test B: Both characters present together in Scene 1');

    // Verify Speaker/Listener Alternation
    const scene1Speaker = pkg2.scenes[0].charactersPresent.find(c => c.isSpeaking);
    const scene1Listener = pkg2.scenes[0].charactersPresent.find(c => !c.isSpeaking);
    assert(Boolean(scene1Speaker && scene1Listener), 'Test B: One character speaks while second character listens/reacts');
  } catch (err: any) {
    assert(false, `Test B (2-character story) failed: ${err.message}`);
  }

  // Test C: 3-Character Story (Family / Group Dynamics)
  try {
    const story3Char = {
      title: 'माँ, बेटा और बेटी',
      description: 'घर के आँगन में माँ अपने दोनों बच्चों को सीख देती है और तीनों मिलकर स्वादिष्ट खीर बनाते हैं।',
    };
    const pkg3 = StoryAnalyzer.createFallbackAnalysis(story3Char);
    assert(pkg3.characters.length >= 2, 'Test C: Multi-character group extracted');
    assert(pkg3.characters[0].appearance.skinTone !== undefined, 'Test C: Consistent skin tone and features');
    assert(pkg3.characters[0].clothing.outfit !== undefined, 'Test C: Character has distinct outfit');
    assert(pkg3.scenes.length === 4, 'Test C: 4 full visual story scenes planned');
  } catch (err: any) {
    assert(false, `Test C (3-character story) failed: ${err.message}`);
  }

  // --- Test 14: Ramayana Story Library Integrity (All 7 Kandas - 84 Episodes) ---
  console.log('\n[Phase 9] Testing Ramayana Story Library Integrity (All 7 Kandas - 84 Episodes)...');
  try {
    const kandas = [
      { name: 'bala-kanda', prefix: 'bala' },
      { name: 'ayodhya-kanda', prefix: 'ayodhya' },
      { name: 'aranya-kanda', prefix: 'aranya' },
      { name: 'kishkindha-kanda', prefix: 'kishkindha' },
      { name: 'sundara-kanda', prefix: 'sundara' },
      { name: 'yuddha-kanda', prefix: 'yuddha' },
      { name: 'uttara-kanda', prefix: 'uttara' },
    ];

    let allIndexesValid = true;
    let totalStoriesFound = 0;
    let invalidStoryFiles: string[] = [];

    for (const k of kandas) {
      const indexPath = `stories/${k.name}/story-index.md`;
      if (!fs.existsSync(indexPath)) {
        allIndexesValid = false;
        continue;
      }
      const indexContent = fs.readFileSync(indexPath, 'utf-8');
      if (!indexContent.includes(`${k.prefix}-001`) || !indexContent.includes(`${k.prefix}-012`)) {
        allIndexesValid = false;
      }

      for (let i = 1; i <= 12; i++) {
        const numStr = String(i).padStart(3, '0');
        const storyId = `story-${numStr}.md`;
        const filePath = `stories/${k.name}/${storyId}`;
        if (!fs.existsSync(filePath)) {
          invalidStoryFiles.push(filePath);
          continue;
        }

        totalStoriesFound++;
        const content = fs.readFileSync(filePath, 'utf-8');
        const isValid =
          content.includes('## Metadata') &&
          content.includes('## Complete Hindi Narration') &&
          content.includes('## Scene Breakdown') &&
          content.includes('## Instagram Metadata') &&
          (content.includes('Status: Pending') || content.includes('Status: Published'));

        if (!isValid) {
          invalidStoryFiles.push(filePath);
        }
      }
    }

    assert(allIndexesValid, 'All 7 Kandas have complete story indexes covering 12 episodes each');
    assert(totalStoriesFound === 84, 'All 84 Ramayana story files exist on disk');
    assert(invalidStoryFiles.length === 0, 'All 84 Ramayana story files pass strict structural and lifecycle validation');
  } catch (err: any) {
    assert(false, `Ramayana Story Library test failed: ${err.message}`);
  }

  // --- Test 15: Autonomous 6-Hour Ramayana Episode Queue & Loader ---
  console.log('\n[Phase 9] Testing Autonomous 6-Hour Ramayana Episode Queue & Loader...');
  try {
    const nextStory = findNextPendingRamayanaStory();
    assert(nextStory !== null, 'Queue returns next pending Ramayana story');
    if (nextStory) {
      assert(nextStory.id.startsWith('bala-'), 'Next pending story belongs to active Bala Kanda');
      assert(nextStory.kandaName === 'Bala Kanda', 'Next pending story belongs to Bala Kanda');
      assert(typeof nextStory.seq === 'number', 'First story has valid sequence number');
      assert(nextStory.scenes.length === 4, 'Story contains exactly 4 visual scenes');
      assert(nextStory.completeNarration.length > 100, 'Story has complete Hindi narration ready for TTS');
      assert(Boolean(nextStory.title), 'Story has valid Hindi episode title');
      assert(Boolean(nextStory.igTitle), 'Story has Instagram suggested title');
      assert(Boolean(nextStory.hashtags), 'Story has Instagram hashtags');

      // Test narrative chunk distribution
      const chunks = distributeNarrationIntoScenes(nextStory.completeNarration, 4);
      assert(chunks.length === 4, 'Narration distributed evenly into 4 distinct scene narrative chunks');
      assert(chunks.every(c => c.length > 20), 'Every scene receives substantial, complete storytelling narrative');
    }
  } catch (err: any) {
    assert(false, `Ramayana Episode Queue test failed: ${err.message}`);
  }

  // --- Test 16: Reel Deconstructor & Multimodal Viral Reverse Engineering ---
  console.log('\n[Phase 10] Testing Reel Deconstructor & Trend Synthesizer Pipeline...');
  try {
    const deconstructor = new ReelDeconstructor();
    assert(deconstructor !== null, 'ReelDeconstructor successfully instantiated');

    // Test deconstruction data structure
    const sampleDeconstruction = (deconstructor as any).buildFallbackDeconstruction('How Deep Bridge Pillars Stand Under Water', 'MegaEngineering');
    assert(Boolean(sampleDeconstruction.hook.first3SecondsVisual), 'Deconstruction contains 0-3s visual hook analysis');
    assert(typeof sampleDeconstruction.hook.predictedRetentionScore === 'number', 'Predicted retention score is valid number');
    assert(Boolean(sampleDeconstruction.pacing.narrativeArc.hook), 'Narrative arc contains hook definition');
    assert(Boolean(sampleDeconstruction.adaptations.tech.conceptHeadline), 'Contains Tech channel adaptation blueprint');
    assert(Boolean(sampleDeconstruction.adaptations.story.conceptHeadline), 'Contains Story channel adaptation blueprint');

    // Test robustness against incomplete/undefined hook structure
    const incompleteDeconstruction: any = {
      sourceUrl: 'https://instagram.com/reel/12345',
      originalTitle: 'Incomplete Test Reel',
      deconstructedAt: new Date().toISOString(),
    };
    let threwOnMissingHook = false;
    try {
      (deconstructor as any).saveDeconstructionReport(incompleteDeconstruction);
    } catch {
      threwOnMissingHook = true;
    }
    assert(!threwOnMissingHook, 'saveDeconstructionReport gracefully handles undefined hook without throwing TypeError');

    // Test Trend Synthesizer Plan Generation
    const synthesizer = new TrendSynthesizer();
    assert(synthesizer !== null, 'TrendSynthesizer successfully instantiated');

    const techPlan = (synthesizer as any).buildFallbackPlan(sampleDeconstruction.adaptations.tech, 'TECH_MEME_CHANNEL');
    assert(Boolean(techPlan.headline), 'Tech cloned plan contains catchy headline');
    assert(techPlan.scenes.length === 4, 'Tech cloned plan contains exactly 4 visual scenes');
    assert(Boolean(techPlan.voiceoverScript), 'Tech cloned plan contains complete voiceover narration');
    assert(Boolean(techPlan.hashtags), 'Tech cloned plan contains SEO hashtags');

    const storyPlan = (synthesizer as any).buildFallbackPlan(sampleDeconstruction.adaptations.story, 'STORY_CHANNEL');
    assert(Boolean(storyPlan.headline), 'Story cloned plan contains catchy Hindi headline');
    assert(storyPlan.scenes.length === 4, 'Story cloned plan contains exactly 4 visual scenes');
    assert(Boolean(storyPlan.engagementQuestion), 'Story cloned plan contains audience engagement prompt');

    // Test Telegram Bot Instantiation & Multi-Reel Queue
    const bot = new TelegramViralBot();
    assert(typeof bot.isConfigured === 'function', 'TelegramViralBot exposes isConfigured check');
    assert(typeof (bot as any).queueIncomingReel === 'function', 'TelegramViralBot exposes queueIncomingReel for multi-reel processing');
    assert(typeof (bot as any).dispatchToGitHubActions === 'function', 'TelegramViralBot exposes dispatchToGitHubActions for cloud offloading');
    assert(Array.isArray((bot as any).reelQueue), 'TelegramViralBot maintains FIFO reel queue');
    const fakeDecon: any = { originalTitle: '', originalAuthor: '', hook: { firstSentenceSpoken: '' }, viralPsychologyTrigger: '' };
    assert(bot.autoDetectChannel(fakeDecon, 'https://www.instagram.com/reel/abc') === 'TECH_MEME_CHANNEL', 'Instagram URL alone does not force Story channel');
    assert(autoDetectChannel(fakeDecon, 'https://www.instagram.com/reel/abc') === 'TECH_MEME_CHANNEL', 'Standalone autoDetectChannel export works');
    assert(bot.autoDetectChannel(fakeDecon, 'how to program a good API') === 'TECH_MEME_CHANNEL', 'Substrings like progRAM/GOOd do not trigger Story');
    assert(bot.autoDetectChannel(fakeDecon, 'Shri Ram and Hanuman katha') === 'STORY_CHANNEL', 'Story keywords route to Story channel');
    assert(bot.autoDetectChannel(fakeDecon, 'हनुमान जी की कहानी') === 'STORY_CHANNEL', 'Hindi story keywords route to Story channel');
    assert(!bot.isAuthorizedChat('999999999'), 'Unknown chat is not authorized to trigger publishing');
    assert(escapeHtml('a <b> & c') === 'a &lt;b&gt; &amp; c', 'Dynamic Telegram text is HTML-escaped');
    const report = formatImproverReport('✅ Improved <x>', [
      { name: 'Office Se Ghar Tak', handle: '@officeseghartak97', instagram: { followers: 1234, videosThisWeek: 5, likes: 300, comments: 20, sampled: 25 }, facebook: null },
    ]);
    assert(report.includes('Improved &lt;x&gt;') && report.includes('1,234') && report.includes('5 videos this week'), 'Improver report shows outcome and Instagram stats');
    assert(report.includes('Facebook: <i>unavailable'), 'Improver report marks missing Facebook stats instead of showing zeros');
  } catch (err: any) {
    assert(false, `Reel Deconstructor & Trend Synthesizer test failed: ${err.message}`);
  }

  // --- Test 17: Whisper Subtitle Engine & Remotion Declarative Framework ---
  console.log('\n[Phase 11] Testing Local Whisper Subtitle Engine & Remotion Framework...');
  try {
    const whisper = new WhisperAligner();
    assert(whisper !== null, 'WhisperAligner instantiated successfully');
    assert(typeof whisper.isAvailable === 'function', 'WhisperAligner exposes isAvailable check');
    // Model is downloaded on first use (gitignored), so only check the probe works; CI runners start without it
    assert(typeof whisper.isAvailable() === 'boolean', 'Whisper availability probe returns a boolean');

    const remotionRenderer = new RemotionReelRenderer();
    assert(remotionRenderer !== null, 'RemotionReelRenderer instantiated successfully');
    assert(typeof remotionRenderer.renderReel === 'function', 'RemotionReelRenderer exposes renderReel method');
    assert(fs.existsSync('assets/fonts/NotoSansDevanagari.ttf'), 'NotoSansDevanagari font is present in assets/fonts');
  } catch (err: any) {
    assert(false, `Whisper & Remotion test failed: ${err.message}`);
  }

  // --- Test 18: Telegram Autonomous AI Coding Engineer ---
  console.log('\n[Phase 12] Testing Telegram Autonomous AI Coding Engineer...');
  try {
    const engineer = new CodeEngineer();
    assert(engineer !== null, 'CodeEngineer instantiated successfully');
    assert(typeof engineer.isAuthorized === 'function', 'CodeEngineer exposes isAuthorized security check');
    assert(engineer.isAuthorized('813927849'), 'Owner chat ID 813927849 is authorized');
    assert(!engineer.isAuthorized('999999999'), 'Unknown chat ID is blocked by security shield');
    assert(typeof engineer.executeInstruction === 'function', 'CodeEngineer exposes executeInstruction method');
    const owner = engineer.homeRepo.split('/')[0];
    assert(engineer.resolveRepo(undefined) === engineer.homeRepo, '/code without @repo targets the home repo');
    assert(engineer.resolveRepo('my-site') === `${owner}/my-site`, '/code @name resolves to the owner\'s repo');
    assert(engineer.resolveRepo('someone-else/repo') === null, '/code refuses repos of other owners');
    assert(engineer.resolveRepo('../etc') === null && engineer.resolveRepo('a b') === null, '/code rejects malformed repo names');
    assert(typeof engineer.executeInstruction === 'function', 'CodeEngineer exposes executeInstruction method');

    // Test context extraction prioritizing target files and keyword excerpts
    const context = engineer.gatherContext('Error with gh release create in src/reelsmith/engine/trend-synthesizer.ts');
    assert(context.includes('trend-synthesizer.ts'), 'gatherContext prioritizes explicitly mentioned files');
    assert(context.includes('hostAssetOnGitHub') || context.includes('release'), 'gatherContext extracts relevant keyword lines');

    // Test surgical replacement logic
    const sampleCode = `function test() {\n  const x = 1;\n  const y = 2;\n  return x + y;\n}`;
    const replacedExact = engineer.applyReplacement(sampleCode, 'const x = 1;', 'const x = 10;');
    assert(replacedExact.includes('const x = 10;'), 'applyReplacement replaces exact match');

    const sampleCrlf = `function test() {\r\n  const a = "alpha";\r\n}`;
    const replacedCrlf = engineer.applyReplacement(sampleCrlf, 'const a = "alpha";', 'const a = "omega";');
    assert(replacedCrlf.includes('const a = "omega";'), 'applyReplacement handles CRLF normalization');

    const sampleSpaces = `function test() {\n  const msg = "hello";   \n  return msg;\n}`;
    const replacedSpaces = engineer.applyReplacement(sampleSpaces, '  const msg = "hello";\n', '  const msg = "world";\n');
    assert(replacedSpaces.includes('"world"'), 'applyReplacement handles whitespace-tolerant lines');

    let threwExpected = false;
    try {
      engineer.applyReplacement(sampleCode, 'const nonExistent = true;', 'const val = false;');
    } catch {
      threwExpected = true;
    }
    assert(threwExpected, 'applyReplacement throws descriptive error on non-existent block');

    const gitErr = 'Command failed: git push https://x-access-token:ghs_SECRET123@github.com/o/r.git master\nfatal: https://bob:hunter2@example.com/x denied';
    const redacted = redactSecrets(gitErr);
    assert(!redacted.includes('ghs_SECRET123') && !redacted.includes('hunter2') && redacted.includes('***@github.com'), 'redactSecrets strips tokens from git error messages');

    assert(isHealerEditablePath('src/x.ts'), 'Healer path check accepts src/x.ts');
    assert(isHealerEditablePath('package.json') && isHealerEditablePath('tests/a.test.ts'), 'Healer path check accepts package.json and tests/');
    assert(
      !isHealerEditablePath('../etc/passwd') && !isHealerEditablePath('/tmp/x') && !isHealerEditablePath('.github/workflows/a.yml') && !isHealerEditablePath('README.md') && !isHealerEditablePath('src/../.env'),
      'Healer path check rejects traversal, absolute, workflow and non-allowlisted paths'
    );
  } catch (err: any) {
    assert(false, `CodeEngineer test failed: ${err.message}`);
  }

  // --- Test 19: Unified GitHub Asset Hosting & Resilient Cloud CDN ---
  console.log('\n[Phase 13] Testing Unified GitHub Asset Hosting & Resilient Cloud CDN...');
  try {
    assert(GitHubAssetHost.getMimeType('video.mp4') === 'video/mp4', 'MIME type correctly identifies video/mp4');
    assert(GitHubAssetHost.getMimeType('image.png') === 'image/png', 'MIME type correctly identifies image/png');
    assert(GitHubAssetHost.getMimeType('audio.mp3') === 'audio/mpeg', 'MIME type correctly identifies audio/mpeg');
    assert(typeof GitHubAssetHost.hostAssetOnGitHub === 'function', 'hostAssetOnGitHub is exposed as a function');

    // Test rejection of non-existent file
    let rejectedMissing = false;
    try {
      await GitHubAssetHost.hostAssetOnGitHub('/tmp/non_existent_file_12345.mp4', 'Test Missing');
    } catch (err: any) {
      rejectedMissing = err.message.includes('does not exist');
    }
    assert(rejectedMissing, 'hostAssetOnGitHub rejects missing file with clear error');

    // Test Webhook URL fallback when no token and no gh CLI
    const prevWebhook = process.env.WEBHOOK_URL;
    process.env.WEBHOOK_URL = 'https://insta-agent-app.run.app';
    const tmpTestFile = '/tmp/test_asset_host.mp4';
    fs.writeFileSync(tmpTestFile, 'dummy-video-data');
    try {
      const fallbackUrl = await GitHubAssetHost.hostAssetOnGitHub(tmpTestFile, 'Test Fallback', {
        token: '',
        repo: 'test/test',
      });
      assert(fallbackUrl.startsWith('https://insta-agent-app.run.app/media/test_asset_host.mp4'), 'hostAssetOnGitHub gracefully falls back to WEBHOOK_URL');
    } finally {
      if (fs.existsSync(tmpTestFile)) fs.unlinkSync(tmpTestFile);
      if (prevWebhook !== undefined) process.env.WEBHOOK_URL = prevWebhook;
      else delete process.env.WEBHOOK_URL;
    }

    // Verify TrendSynthesizer exposes hostAssetOnGitHub
    const synth = new TrendSynthesizer();
    assert(typeof synth.hostAssetOnGitHub === 'function', 'TrendSynthesizer delegates to hostAssetOnGitHub');
  } catch (err: any) {
    assert(false, `GitHubAssetHost test failed: ${err.message}`);
  }

  // --- Test 20: Studio Voiceover Prosody & Decoupled Genre Prompts ---
  console.log('\n[Phase 14] Testing Studio Voiceover Prosody & Decoupled Genre Prompts...');
  try {
    // 1. Test Hindi Text Normalization for Natural Speech
    const sampleHindi = '५० फुट गहरा पानी, 2 इंच की लकड़ी—चोर ने कहा "नहीं"!!';
    const normalized = normalizeHindiTextForTTS(sampleHindi);
    assert(normalized.includes('पचास') || normalized.includes('५०'), 'Normalizes Hindi numbers appropriately');
    assert(normalized.includes('दो'), 'Converts Arabic numerals into natural Hindi speech words');
    assert(!normalized.includes('—'), 'Replaces em-dashes with natural breath pauses');
    assert(!normalized.includes('"'), 'Removes disruptive quotes');

    // 2. Test Studio Vocal Mastering Audio Filter
    assert(VOICE_MASTER_AF.includes('highpass=f=80'), 'Mastering filter includes 80Hz rumble cut');
    assert(VOICE_MASTER_AF.includes('3500'), 'Mastering filter includes 3.5kHz vocal presence boost');
    assert(VOICE_MASTER_AF.includes('220'), 'Mastering filter includes 220Hz warmth enhancement');
    assert(VOICE_MASTER_AF.includes('acompressor'), 'Mastering filter includes dynamic compressor');
    assert(VOICE_MASTER_AF.includes('loudnorm'), 'Mastering filter includes EBU R128 loudness normalization');

    // 2a. Motion analysis: frozen runs and static reels must be caught with timestamps
    const still = Array.from({ length: 20 }, () => new Uint8Array(100).fill(120));
    const moving = Array.from({ length: 20 }, (_, i) => new Uint8Array(100).fill(i * 10));
    const stillMotion = analyzeMotion(still, 5);
    assert(stillMotion.movingFraction === 0 && stillMotion.frozenSegments.length === 1, 'Motion: identical frames are reported as frozen');
    assert(analyzeMotion(moving, 5).movingFraction === 1 && analyzeMotion(moving, 5).frozenSegments.length === 0, 'Motion: changing frames are moving, not frozen');
    const half = [...moving.slice(0, 10), ...Array.from({ length: 10 }, () => new Uint8Array(100).fill(90))];
    const halfMotion = analyzeMotion(half, 5);
    assert(halfMotion.frozenSegments.length === 1 && halfMotion.frozenSegments[0].startSec > 1.5, 'Motion: frozen stretch in the second half gets its start time');

    // 2b. Expressive narration: emotion from the scene plan, sentence split for per-line prosody
    assert(emotionForScene('CLIMAX_TURNING_POINT', ['Terrified and trembling']) === 'tense', 'Emotion: fear in character state overrides beat');
    assert(emotionForScene('CLIMAX_TURNING_POINT', ['Determined']) === 'excited', 'Emotion: determination reads as excited');
    assert(emotionForScene('RESOLUTION_AND_MORAL', []) === 'warm', 'Emotion: falls back to resolution beat');
    assert(emotionForScene(undefined, []) === 'calm', 'Emotion: unknown scene defaults to calm');
    assert(splitHindiSentences('पहला वाक्य। दूसरा! तीसरा?').length === 3, 'Sentence split keeps 3 Hindi sentences with terminators');

    // 3. Test Story Voice Persona Configuration
    assert(CONFIG.accounts.story.voice === 'hi-IN-SwaraNeural', 'Story channel default voice is hi-IN-SwaraNeural for expressive female storytelling');

    // 4. Test Genre-Decoupled Prompts
    const synth = new TrendSynthesizer();
    const mockDeconstruct: any = {
      hook: { hookCategory: 'Cognitive Mystery', patternInterruptType: 'Visual Paradox', predictedRetentionScore: 92 },
      pacing: { narrativeArc: { hook: 'Hook', risingAction: 'Rise', turningPoint: 'Turn', resolutionOrPayoff: 'Payoff' } },
      adaptations: {
        tech: { conceptHeadline: 'Bridge Pillar Construction', hookFormulaToReplicate: 'Mystery' },
        story: { conceptHeadline: 'Birbal Magical Sticks', hookFormulaToReplicate: 'Mystery' },
      },
    };

    const storyPrompt = (synth as any).buildStoryPlanPrompt(mockDeconstruct, mockDeconstruct.adaptations.story, '');
    assert(storyPrompt.includes('3D Cinematic') || storyPrompt.includes('FOLKLORE AESTHETIC') || storyPrompt.includes('3D Animated') || storyPrompt.includes('Pixar'), 'Story prompt enforces cinematic 3D storytelling');
    assert(storyPrompt.includes('100% FAITHFUL TO THE SOURCE TOPIC') || storyPrompt.includes('NO flat slides') || storyPrompt.includes('NO robots'), 'Story prompt mandates dynamic topic faithfulness');
    assert(storyPrompt.includes('"characters"'), 'Story prompt mandates character cast definition for 100% facial and attire consistency');

    const techPrompt = (synth as any).buildTechPlanPrompt(mockDeconstruct, mockDeconstruct.adaptations.tech, '');
    assert(techPrompt.includes('photoreal 3D cinematic CGI') || techPrompt.includes('Unreal Engine 5'), 'Tech prompt mandates 3D photoreal CGI');
    assert(techPrompt.includes('waterline') || techPrompt.includes('cross-section') || techPrompt.includes('macro'), 'Tech prompt includes engineering POV options');
  } catch (err: any) {
    assert(false, `Voiceover & Prompts test failed: ${err.message}`);
  }

  console.log(`\n============================================================`);
  console.log(`   TEST SUMMARY: ${passed} PASSED | ${failed} FAILED`);
  console.log(`============================================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runReelsmithTests().catch(err => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
