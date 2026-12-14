import * as fs from 'fs';
import * as path from 'path';
import { execSync, execFileSync } from 'child_process';
import axios from 'axios';
import { CONFIG } from '../config.js';
import { redactSecrets } from '../bot/code-engineer.js';
import { sanitizeAndParseJson } from '../../story-agent.js';
import { sendImproverReport } from '../growth/telegram-report.js';

export interface ResearchBrief {
  trendingInsight: string;
  actionableHypothesis: string;
  targetDomain: 'AI_VIDEO_PROMPTS' | 'STORY_PROMPTS' | 'HOOK_STRATEGY' | 'VIDEO_PACING' | 'PROMPT_ENGINEERING' | 'TREND_SCOUTING' | 'ANALYTICS';
  recommendedFile: string;
}

export interface ImprovementRecord {
  id: string;
  category: 'PERFORMANCE' | 'PROMPTS' | 'ARCHITECTURE' | 'RELIABILITY' | 'DOCUMENTATION';
  researchInsight?: string;
  description: string;
  filesModified: string[];
  testPassed: boolean;
  status: 'COMMITTED' | 'PROPOSED' | 'SKIPPED';
  timestamp: string;
}

export class RepoImprover {
  private logFile: string;
  /** One-line result of the last cycle, sent in the Telegram report. */
  public lastOutcome = 'Did not run.';

  /** Tries the configured model, then fallbacks; transient 404/429/5xx on one model no longer kills the run. */
  private async callGemini(prompt: string): Promise<string> {
    const models = Array.from(new Set([CONFIG.gemini.model, 'gemini-3.1-flash-lite', 'gemini-3-flash-preview', 'gemini-flash-latest']));
    let lastErr = '';
    for (const model of models) {
      try {
        const res = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${CONFIG.gemini.apiKey}`,
          { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } },
          { timeout: 90000 }
        );
        const text = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text;
      } catch (err: any) {
        lastErr = `${model}: ${err.response?.status || ''} ${err.response?.data?.error?.message || err.message}`;
        console.warn(`[Reelsmith DevOps] Gemini note (${lastErr})`);
        if (err.response?.status === 429 || err.response?.status >= 500) await new Promise(r => setTimeout(r, 3000));
      }
    }
    throw new Error(`All Gemini models failed. Last: ${lastErr}`);
  }

  constructor() {
    this.logFile = CONFIG.paths.improvementsFile;
    fs.mkdirSync(CONFIG.paths.dataDir, { recursive: true });
  }

  public getHistory(): ImprovementRecord[] {
    if (fs.existsSync(this.logFile)) {
      try {
        return JSON.parse(fs.readFileSync(this.logFile, 'utf-8'));
      } catch {
        return [];
      }
    }
    return [];
  }

  public logImprovement(record: ImprovementRecord): void {
    const history = this.getHistory();
    history.unshift(record);
    fs.writeFileSync(this.logFile, JSON.stringify(history.slice(0, 50), null, 2));
    this.updateMarkdownLog(history);
  }

  private updateMarkdownLog(history: ImprovementRecord[]) {
    const mdPath = path.resolve('reports/REELSMITH_IMPROVEMENTS.md');
    const md = `# 🛠️ Reelsmith Autonomous GitHub Self-Improvement Log
*Last Hourly Cycle: ${new Date().toLocaleString()}*

Reelsmith runs an autonomous research-and-engineering loop **every 1 hour** on GitHub Actions. It scans live industry signals, researches viral short-form retention techniques, formulates an actionable hypothesis, tests the code, and commits verified updates directly to \`master\`.

---

| Timestamp | Category | Research Insight & Improvement | Files Modified | Verification | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
${history
  .map(
    h =>
      `| ${new Date(h.timestamp).toLocaleString()} | \`${h.category}\` | ${h.researchInsight ? `**[Research: ${h.researchInsight}]**<br>` : ''}${h.description} | \`${h.filesModified.join(', ')}\` | ${h.testPassed ? '✓ Tests Passed' : '✗ Failed'} | **${h.status}** |`
  )
  .join('\n')}

---
*Maintained autonomously by Reelsmith Research & DevOps Engine.*
`;
    fs.writeFileSync(mdPath, md);
  }

  public runAudit(): { healthy: boolean; issuesFound: string[]; recommendations: string[] } {
    console.log('[Reelsmith DevOps] Running autonomous repository health audit...');
    const issuesFound: string[] = [];
    const recommendations: string[] = [];

    // 1. Check TypeScript compilation
    try {
      execSync('npx tsc --noEmit', { stdio: 'pipe' });
    } catch {
      issuesFound.push('TypeScript compilation errors detected in workspace.');
    }

    // 2. Check font assets
    if (!fs.existsSync('assets/fonts/NotoSansDevanagari.ttf')) {
      issuesFound.push('Missing NotoSansDevanagari.ttf in assets/fonts.');
      recommendations.push('Restore Hindi Devanagari font asset.');
    }

    // 3. Check git hygiene
    try {
      const gitStatus = execSync('git status --short', { encoding: 'utf-8' });
      if (gitStatus.includes('.env')) {
        issuesFound.push('CRITICAL: .env file is tracked or staged in git!');
        recommendations.push('Ensure .env is in .gitignore and unstaged.');
      }
    } catch {}

    const healthy = issuesFound.length === 0;
    console.log(`[Reelsmith DevOps] Audit complete. Status: ${healthy ? 'HEALTHY' : 'ATTENTION NEEDED'}`);
    return { healthy, issuesFound, recommendations };
  }

  private async conductHourlyResearch(): Promise<ResearchBrief | null> {
    console.log('[Reelsmith Research] Conducting hourly viral content & technology research sweep...');

    // 1. Fetch live external tech signals
    const signals: string[] = [];
    try {
      const hnRes = await axios.get('https://hacker-news.firebaseio.com/v0/topstories.json');
      const topIds = (hnRes.data || []).slice(0, 5);
      const promises = topIds.map((id: number) =>
        axios.get(`https://hacker-news.firebaseio.com/v0/item/${id}.json`).catch(() => null)
      );
      const items = await Promise.all(promises);
      for (const it of items) {
        if (it?.data?.title) signals.push(it.data.title);
      }
    } catch {}

    // 2. Load existing knowledge base
    let knowledgeSnippet = '';
    const knowledgePath = path.resolve('reelsmith_knowledge.json');
    if (fs.existsSync(knowledgePath)) {
      try {
        const k = JSON.parse(fs.readFileSync(knowledgePath, 'utf-8'));
        knowledgeSnippet = JSON.stringify(k.winningPatterns || {});
      } catch {}
    }

    const prompt = `You are the Lead Research Director & Growth Scientist for Reelsmith.
We operate two automated Instagram video channels:
1. @officeseghartak97 (Tech news, AI tools, developer relatable memes)
2. @kahanikiduniya58 (Sacred Valmiki Ramayana 84-episode epic + StoryWeaver moral stories with 100% Google Veo 3.1 AI video generation)

Current Live Market Signals:
${signals.map(s => `- ${s}`).join('\n') || '- Next-Gen AI agent automation and daily productivity'}

Current Winning Knowledge:
${knowledgeSnippet}

Conduct an hourly research synthesis:
1. Identify an emerging viral trend, psychological retention technique, prompt engineering enhancement, or audio/visual pacing improvement across our automated channels.
2. Formulate a concrete research hypothesis: "By enhancing X in file Y, we will increase viewer retention, prompt quality, or video aesthetics because Z".
3. Select the best candidate file to update:
   - "src/story/ai-video-provider.ts"
   - "src/story/character-bible.ts"
   - "src/story/story-analyzer.ts"
   - "src/story/animation-quality-gate.ts"
   - "src/story/speech-aligner.ts"
   - "src/story-agent.ts"
   - "src/reelsmith/research/hook-matrix.ts"
   - "src/reelsmith/research/trend-scout.ts"
   - "src/reelsmith/analyzer/hook-evaluator.ts"
   - "src/reelsmith/growth/learning-matrix.ts"
   - "src/index.ts"

Return strictly valid JSON:
{
  "trendingInsight": "Concise summary of the discovered trend / prompt engineering technique",
  "actionableHypothesis": "Exact reason and expected improvement",
  "targetDomain": "AI_VIDEO_PROMPTS" | "STORY_PROMPTS" | "HOOK_STRATEGY" | "VIDEO_PACING" | "PROMPT_ENGINEERING" | "TREND_SCOUTING" | "ANALYTICS",
  "recommendedFile": "src/..."
}`;

    try {
      const rawText = await this.callGemini(prompt);
      const parsed = sanitizeAndParseJson<any>(rawText);
      if (parsed.trendingInsight && parsed.recommendedFile && fs.existsSync(parsed.recommendedFile)) {
        return parsed as ResearchBrief;
      }
    } catch (err: any) {
      console.warn('[Reelsmith Research] Note on research sweep:', err.message);
    }

    return null;
  }

  public async runAutonomousAICycle(): Promise<void> {
    console.log(`
============================================================
   🛠️ REELSMITH: HOURLY AI RESEARCH & CODE IMPROVEMENT LOOP
============================================================
Time: ${new Date().toLocaleString()}
Mode: Hourly Autonomous Deep Research -> Verified Code Update
`);

    if (!CONFIG.gemini.apiKey) {
      console.log('Gemini API key missing. Running health check only.');
      this.lastOutcome = '⏸ No change: GEMINI_API_KEY is missing.';
      this.runAudit();
      return;
    }

    // Step 1: Conduct Hourly Research
    const research = await this.conductHourlyResearch();
    if (!research) {
      console.log('[Reelsmith DevOps] Research concluded with baseline stability. Running health audit.');
      this.lastOutcome = '⏸ No change: the research step returned nothing usable (Gemini error or no valid target file).';
      this.runAudit();
      return;
    }

    console.log(`\n--- 🔍 Hourly Research Findings ---`);
    console.log(`Insight: "${research.trendingInsight}"`);
    console.log(`Hypothesis: "${research.actionableHypothesis}"`);
    console.log(`Target File: ${research.recommendedFile}\n`);

    const targetFile = research.recommendedFile;
    const fileContent = fs.readFileSync(path.resolve(targetFile), 'utf-8');

    // Step 2: Formulate surgical code update based on research
    const prompt = `You are the Principal AI Software Engineer for Reelsmith.
Your mission: implement the following research improvement in "${targetFile}":

Research Finding: "${research.trendingInsight}"
Actionable Hypothesis: "${research.actionableHypothesis}"
Target Domain: "${research.targetDomain}"

Source Code of "${targetFile}":
\`\`\`typescript
${fileContent.slice(0, 8000)}
\`\`\`

Rules for Implementation:
1. Must be 100% type-safe and compile cleanly with TypeScript (tsc).
2. Must NOT break any existing function signatures or exports.
3. Must NOT touch secrets, .env, or credentials.
4. Provide an EXACT "searchString" (unique literal block of 3-10 lines copied VERBATIM from the file) and an improved "replacementString".
5. The replacement must NOT introduce new undeclared types or new external packages. Use only existing imports and variables in the file.
6. Video prompt style, negative prompt and prompt-writing rules live ONLY in VISUAL_STYLES, BASE_NEGATIVE_PROMPT and VISUAL_PROMPT_RULES in src/story/ai-video-provider.ts; buildCinematicScenePrompt adds style, cast, aspect ratio and the no-text rule once. Improve those in place; never add style words, aspect ratio, camera boilerplate, quoted dialogue or caption text to prompts in other files.

Return strictly valid JSON:
{
  "category": "PERFORMANCE" | "PROMPTS" | "ARCHITECTURE" | "RELIABILITY",
  "title": "Short title describing the change",
  "rationale": "1-2 sentences on how this code change fulfills the research insight",
  "searchString": "exact block to replace",
  "replacementString": "improved replacement code"
}`;

    try {
      const rawText = await this.callGemini(prompt);
      const parsed = sanitizeAndParseJson<any>(rawText);

      // Normalize line endings to avoid CRLF / LF mismatches
      const normFile = fileContent.replace(/\r\n/g, '\n');
      const normSearch = (parsed.searchString || '').replace(/\r\n/g, '\n');

      if (!normSearch || !parsed.replacementString || !normFile.includes(normSearch)) {
        console.log('[Reelsmith DevOps] Proposed replacement was ambiguous. Preserving existing code.');
        this.lastOutcome = `⏸ No change: the proposed edit for ${targetFile} did not match the file exactly. Idea was: ${research.trendingInsight}`;
        this.runAudit();
        return;
      }

      console.log(`[Reelsmith DevOps] Applying researched improvement: "${parsed.title}"...`);
      const updatedContent = normFile.replace(normSearch, parsed.replacementString);
      fs.writeFileSync(path.resolve(targetFile), updatedContent);

      // Step 3: Mandatory Validation Gate
      let verified = false;
      let failureTail = '';
      try {
        execSync('npm run build && npm test', { stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
        verified = true;
      } catch (testErr: any) {
        const out = `${testErr.stdout?.toString() || ''}${testErr.stderr?.toString() || ''}`;
        failureTail = (out.match(/✗ FAIL:.*$/gm) || []).slice(0, 3).join('; ') || out.trim().split('\n').slice(-3).join(' ');
        console.warn(`[Reelsmith DevOps] Test verification failed. Reverting changes for safety. Reason: ${failureTail}`);
        fs.writeFileSync(path.resolve(targetFile), fileContent); // Revert!
      }

      if (verified) {
        console.log(`[Reelsmith DevOps] Verification PASSED. Committing and pushing to master...`);
        try {
          execSync(`git config user.name "github-actions[bot]" || true`);
          execSync(`git config user.email "github-actions[bot]@users.noreply.github.com" || true`);

          // Append to reports/REELSMITH_STRATEGIC_BLUEPRINT.md
          const blueprintPath = path.resolve('reports/REELSMITH_STRATEGIC_BLUEPRINT.md');
          if (fs.existsSync(blueprintPath)) {
            const entry = `\n- **[${new Date().toLocaleString()}] ${parsed.title}**: ${research.trendingInsight} (Target: \`${targetFile}\`)`;
            fs.appendFileSync(blueprintPath, entry);
          }

          this.logImprovement({
            id: `imp-${Date.now()}`,
            category: parsed.category || 'PROMPTS',
            researchInsight: research.trendingInsight,
            description: `${parsed.title}: ${parsed.rationale}`,
            filesModified: [targetFile, 'reports/REELSMITH_IMPROVEMENTS.md', 'reports/REELSMITH_STRATEGIC_BLUEPRINT.md'],
            testPassed: true,
            status: 'COMMITTED',
            timestamp: new Date().toISOString(),
          });

          // No shell: targetFile, insight and title are model-generated text
          execFileSync('git', ['add', '--', targetFile, 'reports/REELSMITH_IMPROVEMENTS.md', 'reports/REELSMITH_STRATEGIC_BLUEPRINT.md']);
          execFileSync('git', ['commit', '-F', '-'], {
            input: `feat(reelsmith-ai): [Research: ${research.trendingInsight.slice(0, 45)}] ${parsed.title}`,
          });

          // Rebase pull and push to master
          try {
            execSync('git pull --rebase origin master || true', { stdio: 'ignore' });
          } catch (_) {}

          const token = CONFIG.github.token;
          if (token && CONFIG.github.repository) {
            execFileSync('git', ['push', `https://x-access-token:${token}@github.com/${CONFIG.github.repository}.git`, 'master']);
          } else {
            execSync(`git push origin master`);
          }

          console.log(`[Reelsmith DevOps] Successfully pushed researched improvement to master! Next run will use latest code.`);
          this.lastOutcome = `✅ Improved ${targetFile}: ${parsed.title}. Why: ${parsed.rationale} (tests passed, pushed to master)`;
        } catch (gitErr: any) {
          const gitMsg = redactSecrets(gitErr.message);
          console.log('Git push note:', gitMsg);
          this.lastOutcome = `⚠️ ${parsed.title}: tests passed but the push to master failed (${gitMsg.slice(0, 150)}).`;
        }
      } else {
        this.logImprovement({
          id: `imp-${Date.now()}`,
          category: parsed.category || 'RELIABILITY',
          researchInsight: research.trendingInsight,
          description: `Attempted: ${parsed.title} (reverted on test failure: ${failureTail})`,
          filesModified: [targetFile],
          testPassed: false,
          status: 'SKIPPED',
          timestamp: new Date().toISOString(),
        });
        this.lastOutcome = `↩️ Tried "${parsed.title}" on ${targetFile} but reverted it because tests failed: ${failureTail}`;
      }
    } catch (err: any) {
      const errMsg = redactSecrets(err.message);
      console.warn('[Reelsmith DevOps] Error during AI improvement cycle:', errMsg);
      this.lastOutcome = `⚠️ No change: the improvement step errored (${errMsg.slice(0, 150)}).`;
    }
  }
}

// Standalone execution
if (process.argv[1] && process.argv[1].includes('repo-improver')) {
  const improver = new RepoImprover();
  improver
    .runAutonomousAICycle()
    .catch(err => {
      improver.lastOutcome = `⚠️ Improver crashed: ${redactSecrets(err.message)}`;
      process.exitCode = 1;
      console.error('Reelsmith Repo Improver error:', redactSecrets(err?.stack || String(err)));
    })
    .finally(() => sendImproverReport(improver.lastOutcome));
}
