import { CONFIG } from '../src/viralx/config.js';
import { evaluateContentHook } from '../src/viralx/analyzer/hook-evaluator.js';
import { factCheckClaim } from '../src/viralx/research/fact-checker.js';
import { generateHookMatrix } from '../src/viralx/research/hook-matrix.js';
import { RepoImprover } from '../src/viralx/devops/repo-improver.js';
import { createDashboardServer } from '../src/viralx/dashboard/server.js';

async function runViralXTests() {
  console.log(`\n============================================================`);
  console.log(`   🧪 RUNNING VIRALX 5-PHASE COMPREHENSIVE TEST SUITE`);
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

  // --- Test 5: DevOps Repository Improver ---
  console.log('\n[Phase 4] Testing DevOps Self-Improver & Health Auditor...');
  try {
    const improver = new RepoImprover();
    const audit = improver.runAudit();
    assert(typeof audit.healthy === 'boolean', 'Repo health audit returns boolean status');
    assert(Array.isArray(audit.issuesFound), 'Issues found is an array');
  } catch (err: any) {
    assert(false, `DevOps audit threw error: ${err.message}`);
  }

  // --- Test 6: Dashboard Server Routes ---
  console.log('\n[Phase 5] Testing Web Dashboard Express Server Initialization...');
  try {
    const app = createDashboardServer();
    assert(typeof app.listen === 'function', 'Express app created with valid listener');
  } catch (err: any) {
    assert(false, `Dashboard server threw error: ${err.message}`);
  }

  console.log(`\n============================================================`);
  console.log(`   TEST SUMMARY: ${passed} PASSED | ${failed} FAILED`);
  console.log(`============================================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runViralXTests().catch(err => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
