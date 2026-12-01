import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import axios from 'axios';
import { CONFIG } from '../config.js';

export interface ImprovementRecord {
  id: string;
  category: 'PERFORMANCE' | 'PROMPTS' | 'ARCHITECTURE' | 'RELIABILITY' | 'DOCUMENTATION';
  description: string;
  filesModified: string[];
  testPassed: boolean;
  status: 'COMMITTED' | 'PROPOSED' | 'SKIPPED';
  timestamp: string;
}

export class RepoImprover {
  private logFile: string;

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
    const mdPath = path.resolve('VIRALX_IMPROVEMENTS.md');
    const md = `# 🛠️ ViralX Autonomous GitHub Self-Improvement Log
*Last Cycle: ${new Date().toLocaleString()}*

ViralX runs an autonomous engineering loop every 6 hours on GitHub Actions to evaluate the repository, optimize prompts, enhance viral hooks, and commit verified updates directly to \`master\`.

---

| Timestamp | Category | Improvement Description | Verification Status | Commit Status |
| :--- | :--- | :--- | :--- | :--- |
${history
  .map(
    h =>
      `| ${new Date(h.timestamp).toLocaleString()} | \`${h.category}\` | ${h.description} | ${h.testPassed ? '✓ Tests Passed' : '✗ Failed'} | **${h.status}** |`
  )
  .join('\n')}

---
*Maintained autonomously by ViralX DevOps Engine.*
`;
    fs.writeFileSync(mdPath, md);
  }

  public runAudit(): { healthy: boolean; issuesFound: string[]; recommendations: string[] } {
    console.log('[ViralX DevOps] Running autonomous repository health audit...');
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

    // 4. Performance & caching check
    if (!fs.existsSync(CONFIG.paths.dataDir)) {
      recommendations.push('Initialize ViralX runtime data directory.');
    }

    const healthy = issuesFound.length === 0;
    console.log(`[ViralX DevOps] Audit complete. Status: ${healthy ? 'HEALTHY' : 'ATTENTION NEEDED'}`);

    return { healthy, issuesFound, recommendations };
  }

  public async runAutonomousAICycle(): Promise<void> {
    console.log(`
============================================================
   🛠️ VIRALX: AUTONOMOUS AI REPOSITORY IMPROVER
============================================================
Time: ${new Date().toLocaleString()}
Mode: 6-Hour Scheduled AI Self-Enhancement Loop
`);

    if (!CONFIG.gemini.apiKey) {
      console.log('Gemini API key missing. Running health check only.');
      this.runAudit();
      return;
    }

    // Read README for high-level repository context
    let repoContext = '';
    const readmePath = path.resolve('README.md');
    if (fs.existsSync(readmePath)) {
      repoContext = fs.readFileSync(readmePath, 'utf-8').slice(0, 1500);
    }

    // Candidate files across the entire agent suite
    const candidateFiles = [
      'src/viralx/analyzer/hook-evaluator.ts',
      'src/viralx/research/trend-scout.ts',
      'src/viralx/research/hook-matrix.ts',
      'src/viralx/analyzer/performance.ts',
      'src/viralx/growth/learning-matrix.ts',
      'src/viralx/engine/video-studio.ts',
      'src/story-agent.ts',
      'src/index.ts',
    ];

    // Pick candidate based on 6-hour time window slot
    const slot = Math.floor(Date.now() / (1000 * 60 * 60 * 6)) % candidateFiles.length;
    const targetFile = candidateFiles[slot];
    const fileContent = fs.readFileSync(path.resolve(targetFile), 'utf-8');

    console.log(`[ViralX DevOps] Selected candidate file for improvement: ${targetFile}...`);

    const prompt = `You are the Principal AI Architect & Growth Strategist for ViralX.
Your objective: inspect this repository and target file, and provide ONE safe, high-value incremental code enhancement.

Repository Goals:
- Autonomous Instagram video agents (@officeseghartak97 for tech news/memes, @kahanikiduniya58 for Hindi stories)
- Maximize audience retention, viral hooks, reliable rendering, and type-safe architecture.

README Context:
\`\`\`markdown
${repoContext}
\`\`\`

Target Source File: "${targetFile}":
\`\`\`typescript
${fileContent.slice(0, 8000)}
\`\`\`

Rules for Improvement:
1. Must be 100% type-safe and compile cleanly with TypeScript (tsc).
2. Must NOT break any existing function signatures or exports.
3. Must NOT touch secrets, .env, or credentials.
4. Focus on:
   - Smarter AI prompts / viral psychological triggers
   - Enhanced error handling or defensive null checks
   - Optimized animations / typography readability
   - Better data validation or caching
5. Provide an EXACT "searchString" (unique literal block of 3-10 lines copied VERBATIM from the file) and an improved "replacementString".
6. The replacement must NOT introduce new undeclared types or new external packages. Use only existing imports and variables in the file.

Return strictly valid JSON:
{
  "category": "PERFORMANCE" | "PROMPTS" | "ARCHITECTURE" | "RELIABILITY",
  "title": "Short improvement title",
  "rationale": "1-2 sentences on why this enhances the agent",
  "searchString": "exact block to replace",
  "replacementString": "improved replacement code"
}`;

    try {
      const res = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.gemini.model}:generateContent?key=${CONFIG.gemini.apiKey}`,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }
      );

      const parsed = JSON.parse(res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
      if (!parsed.searchString || !parsed.replacementString || !fileContent.includes(parsed.searchString)) {
        console.log('[ViralX DevOps] No safe unambiguous replacement identified in this cycle. Logging health audit.');
        this.runAudit();
        return;
      }

      console.log(`[ViralX DevOps] Applying AI proposed improvement: "${parsed.title}"...`);
      const updatedContent = fileContent.replace(parsed.searchString, parsed.replacementString);
      fs.writeFileSync(path.resolve(targetFile), updatedContent);

      // Verify with build and test
      let verified = false;
      try {
        execSync('npm run build && npm test', { stdio: 'pipe' });
        verified = true;
      } catch (testErr) {
        console.warn('[ViralX DevOps] Test verification failed. Reverting changes for safety.');
        fs.writeFileSync(path.resolve(targetFile), fileContent); // Revert!
      }

      if (verified) {
        console.log(`[ViralX DevOps] Verification PASSED. Committing and pushing to master...`);
        try {
          execSync(`git config user.name "github-actions[bot]" || true`);
          execSync(`git config user.email "github-actions[bot]@users.noreply.github.com" || true`);

          this.logImprovement({
            id: `imp-${Date.now()}`,
            category: parsed.category || 'PERFORMANCE',
            description: `${parsed.title}: ${parsed.rationale}`,
            filesModified: [targetFile, 'VIRALX_IMPROVEMENTS.md'],
            testPassed: true,
            status: 'COMMITTED',
            timestamp: new Date().toISOString(),
          });

          execSync(`git add ${targetFile} VIRALX_IMPROVEMENTS.md`);
          execSync(`git commit -m "feat(viralx-improver): ${parsed.title} - ${parsed.rationale}"`);

          // Push to master branch
          const token = CONFIG.github.token;
          if (token && CONFIG.github.repository) {
            execSync(`git push https://x-access-token:${token}@github.com/${CONFIG.github.repository}.git master`);
          } else {
            execSync(`git push origin master`);
          }

          console.log(`[ViralX DevOps] Successfully pushed autonomous improvement to master! Next run will use latest code.`);
        } catch (gitErr: any) {
          console.log('Git push note:', gitErr.message);
        }
      } else {
        this.logImprovement({
          id: `imp-${Date.now()}`,
          category: parsed.category || 'RELIABILITY',
          description: `Attempted: ${parsed.title} (reverted on test failure)`,
          filesModified: [targetFile],
          testPassed: false,
          status: 'SKIPPED',
          timestamp: new Date().toISOString(),
        });
      }
    } catch (err: any) {
      console.warn('[ViralX DevOps] Error during AI improvement cycle:', err.message);
    }
  }
}

// Standalone execution
if (process.argv[1] && process.argv[1].includes('repo-improver')) {
  const improver = new RepoImprover();
  improver.runAutonomousAICycle().catch(err => {
    console.error('ViralX Repo Improver error:', err);
    process.exit(1);
  });
}
