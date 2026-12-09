import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import axios from 'axios';
import { CONFIG } from '../config.js';

export interface CodeEditPlan {
  summary: string;
  commitMessage: string;
  targetFiles: string[];
  edits: {
    filePath: string;
    action: 'REPLACE' | 'WRITE';
    findText?: string;
    replaceText?: string;
    fullContent?: string;
  }[];
}

export interface CodeExecutionResult {
  success: boolean;
  summary: string;
  commitHash?: string;
  commitMessage?: string;
  modifiedFiles: string[];
  testOutput: string;
  errorMessage?: string;
  gitCommitUrl?: string;
}

export class CodeEngineer {
  private apiKey: string;
  private model: string;
  private allowedChatIds: Set<string>;

  constructor() {
    this.apiKey = CONFIG.gemini.apiKey || process.env.GEMINI_API_KEY || '';
    this.model = CONFIG.gemini.model || process.env.GEMINI_MODEL || 'gemini-3-flash-preview';

    // Authorized chat IDs (Owner)
    const allowed = (process.env.ALLOWED_TELEGRAM_ADMINS || process.env.TELEGRAM_CHAT_ID || '813927849')
      .split(',')
      .map(id => id.trim())
      .filter(Boolean);

    this.allowedChatIds = new Set(allowed);
    this.allowedChatIds.add('813927849'); // Always allow owner
  }

  public isAuthorized(chatId: string | number): boolean {
    return this.allowedChatIds.has(String(chatId));
  }

  /**
   * Plans and executes an autonomous code modification from a conversational Telegram prompt.
   */
  public async executeInstruction(
    instruction: string,
    chatId: string | number
  ): Promise<CodeExecutionResult> {
    if (!this.isAuthorized(chatId)) {
      return {
        success: false,
        summary: 'Unauthorized',
        modifiedFiles: [],
        testOutput: '',
        errorMessage: '⛔ Access Denied: Your Telegram account is not authorized to execute code changes.',
      };
    }

    console.log(`\n[CodeEngineer] 🧑‍💻 Received Code Directive: "${instruction}" from Chat ID ${chatId}`);

    // 1. Gather Codebase Context
    const fileSummaries = this.gatherContext(instruction);

    const prompt = `You are a Principal Software Engineer and Staff DevOps Lead for the "insta-agent" codebase.
User Request via Telegram: "${instruction}"

Key Files Summary:
${fileSummaries}

TASK:
Formulate surgical, precise code changes to fulfill the user's request.
Return STRICT JSON matching this schema:
{
  "summary": "1-sentence summary of what you are changing",
  "commitMessage": "feat/fix/refactor: descriptive commit message matching conventional commits",
  "targetFiles": ["src/..."],
  "edits": [
    {
      "filePath": "src/...",
      "action": "REPLACE",
      "findText": "exact literal string to find",
      "replaceText": "exact literal string to replace with"
    }
  ]
}

RULES:
- "findText" must be an EXACT, literal substring from the file (at least 2-4 lines of context so it matches uniquely).
- Ensure TypeScript syntax and imports remain 100% valid.
- Never delete required types or break existing test suites.`;

    const candidateModels = [
      this.model,
      'gemini-3.1-flash-lite',
      'gemini-3.1-flash-lite-preview',
      'gemini-3-flash-preview',
      'gemini-flash-latest',
    ];

    let plan: CodeEditPlan | null = null;
    let lastError = '';

    for (const modelName of candidateModels) {
      try {
        console.log(`[CodeEngineer] Querying ${modelName} for surgical code plan...`);
        const res = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${this.apiKey}`,
          {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          },
          { timeout: 45000 }
        );

        let raw = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) {
          raw = raw.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
          plan = JSON.parse(raw);
          console.log(`[CodeEngineer] ✓ Code plan successfully created via ${modelName}`);
          break;
        }
      } catch (err: any) {
        lastError = err.response?.data?.error?.message || err.message;
        console.warn(`[CodeEngineer] Model ${modelName} note:`, lastError);
        if (err.response?.status === 429) {
          await new Promise(r => setTimeout(r, 1500));
        }
      }
    }

    if (!plan || !plan.edits || plan.edits.length === 0) {
      return {
        success: false,
        summary: 'No edits proposed',
        modifiedFiles: [],
        testOutput: 'N/A (No edits planned)',
        errorMessage: `AI Planning error: ${lastError || 'Could not determine exact file modifications for this instruction.'}`,
      };
    }

    console.log(`[CodeEngineer] Plan formulated: "${plan.summary}"`);
    console.log(`[CodeEngineer] Target Files: ${plan.targetFiles.join(', ')}`);

    // 2. Apply Edits to Disk
    const modifiedFiles: string[] = [];
    const backupContents = new Map<string, string>();

    try {
      for (const edit of plan.edits) {
        const fullPath = path.resolve(edit.filePath);
        if (!fs.existsSync(fullPath)) {
          throw new Error(`Target file does not exist: ${edit.filePath}`);
        }

        const original = fs.readFileSync(fullPath, 'utf-8');
        backupContents.set(fullPath, original);

        if (edit.action === 'REPLACE' && edit.findText && edit.replaceText) {
          const updated = this.applyReplacement(original, edit.findText, edit.replaceText);
          fs.writeFileSync(fullPath, updated, 'utf-8');
          modifiedFiles.push(edit.filePath);
          console.log(`[CodeEngineer] ✓ Applied surgical edit to ${edit.filePath}`);
        } else if (edit.action === 'WRITE' && edit.fullContent) {
          fs.writeFileSync(fullPath, edit.fullContent, 'utf-8');
          modifiedFiles.push(edit.filePath);
          console.log(`[CodeEngineer] ✓ Overwrote ${edit.filePath}`);
        }
      }
    } catch (applyErr: any) {
      console.error(`[CodeEngineer] Error applying edits:`, applyErr.message);
      // Rollback memory backups
      for (const [fPath, oldContent] of backupContents.entries()) {
        fs.writeFileSync(fPath, oldContent, 'utf-8');
      }
      return {
        success: false,
        summary: plan.summary,
        modifiedFiles: [],
        testOutput: 'N/A (Apply failed before test execution)',
        errorMessage: `Apply failed: ${applyErr.message}. Changes rolled back.`,
      };
    }

    // 3. Test & Build Gate
    console.log(`[CodeEngineer] 🧪 Running Quality Gate: npm run build && npm test...`);
    let testOutput = '';

    try {
      execSync('npm run build', { stdio: 'pipe', timeout: 60000 });
      testOutput = execSync('npm test', { encoding: 'utf-8', timeout: 90000 });
      console.log(`[CodeEngineer] ✓ Quality Gate Passed! All tests verified.`);
    } catch (testErr: any) {
      console.error(`[CodeEngineer] 🚨 Quality Gate FAILED!`);
      const errorMsg = (testErr.stdout?.toString() || '') + (testErr.stderr?.toString() || '') + testErr.message;
      testOutput = errorMsg.slice(0, 400);

      // Rollback files
      for (const [fPath, oldContent] of backupContents.entries()) {
        fs.writeFileSync(fPath, oldContent, 'utf-8');
      }
      try {
        execSync('npm run build', { stdio: 'pipe' });
      } catch {}

      return {
        success: false,
        summary: plan.summary,
        modifiedFiles,
        testOutput,
        errorMessage: `Quality Gate Failed (TypeScript or Tests). Changes automatically rolled back to protect master stability.`,
      };
    }

    // Extract passed test count if available
    const passMatch = testOutput.match(/TEST SUMMARY:\s*(\d+)\s*PASSED/i);
    const passCount = passMatch ? `${passMatch[1]}/${passMatch[1]}` : 'All';

    // 4. Git Commit & Push
    let commitHash = '';
    const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';

    try {
      console.log(`[CodeEngineer] Committing and pushing verified code...`);
      for (const f of modifiedFiles) {
        execSync(`git add "${f}"`, { stdio: 'pipe' });
      }

      const safeCommitMsg = (plan.commitMessage || `feat: ${plan.summary}`).replace(/"/g, '\\"');
      execSync(`git commit -m "${safeCommitMsg}"`, { stdio: 'pipe' });

      commitHash = execSync('git rev-parse --short HEAD', { encoding: 'utf-8' }).trim();

      // Push using authenticated credentials
      let ghToken = '';
      try {
        ghToken = execSync('gh auth token 2>/dev/null', { encoding: 'utf-8' }).trim();
      } catch {}

      if (ghToken) {
        execSync(`git push "https://x-access-token:${ghToken}@github.com/${repo}.git" master`, { stdio: 'pipe' });
      } else {
        execSync('git push origin master', { stdio: 'pipe' });
      }

      console.log(`[CodeEngineer] ✓ Successfully pushed commit ${commitHash} to origin/master!`);
    } catch (gitErr: any) {
      console.error(`[CodeEngineer] Git push failed:`, gitErr.message);
      return {
        success: true, // edits and tests passed, but push had network/auth issue
        summary: plan.summary,
        commitHash,
        commitMessage: plan.commitMessage,
        modifiedFiles,
        testOutput: `Tests Passed (${passCount})`,
        errorMessage: `Code compiled and committed locally, but push had error: ${gitErr.message}`,
        gitCommitUrl: `https://github.com/${repo}/commits/master`,
      };
    }

    return {
      success: true,
      summary: plan.summary,
      commitHash,
      commitMessage: plan.commitMessage,
      modifiedFiles,
      testOutput: `All tests passed (${passCount})`,
      gitCommitUrl: `https://github.com/${repo}/commit/${commitHash}`,
    };
  }

  /**
   * Intelligently gathers relevant code context based on user instruction.
   */
  public gatherContext(instruction: string): string {
    const keyFiles = [
      'src/viralx/syndication/github-asset-host.ts',
      'src/viralx/engine/trend-synthesizer.ts',
      'src/viralx/bot/telegram-bot.ts',
      'src/viralx/bot/code-engineer.ts',
      'src/viralx/syndication/custom-video-publisher.ts',
      'src/remotion/components/KineticSubtitles.tsx',
      'src/remotion/components/ProgressBar.tsx',
      'src/remotion/components/ViralReelComposition.tsx',
      'src/remotion/renderer.ts',
      'src/story/whisper-aligner.ts',
      'src/story/keyframe-designer.ts',
      'src/story/ai-video-provider.ts',
      'src/index.ts',
      'src/story-agent.ts',
    ];

    // Detect mentioned files
    const fileMatches = instruction.match(/(?:src\/[a-zA-Z0-9_\-\.\/]+|[a-zA-Z0-9_\-]+\.ts)/g) || [];
    const targetFileSet = new Set<string>();

    for (const m of fileMatches) {
      if (fs.existsSync(m)) {
        targetFileSet.add(m);
      } else {
        const found = keyFiles.find(kf => kf.endsWith(m) || kf.includes(m));
        if (found && fs.existsSync(found)) {
          targetFileSet.add(found);
        }
      }
    }

    for (const kf of keyFiles) {
      if (fs.existsSync(kf)) targetFileSet.add(kf);
    }

    // Extract search keywords from instruction
    const rawTokens = instruction
      .replace(/[^\w\s\-\.]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 4 && !['from', 'this', 'with', 'that', 'have', 'error', 'command'].includes(t.toLowerCase()));

    const summaries: string[] = [];

    for (const filePath of targetFileSet) {
      if (!fs.existsSync(filePath)) continue;
      const content = fs.readFileSync(filePath, 'utf-8');
      const lines = content.split('\n');

      const isDirectlyMentioned = fileMatches.some(m => filePath.includes(m));

      const matchedLineIndices: number[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        for (const token of rawTokens) {
          if (line.toLowerCase().includes(token.toLowerCase())) {
            matchedLineIndices.push(i);
            break;
          }
        }
      }

      if (isDirectlyMentioned || matchedLineIndices.length > 0) {
        const selectedLines = new Set<number>();
        for (let i = 0; i < Math.min(25, lines.length); i++) selectedLines.add(i);

        for (const idx of matchedLineIndices) {
          const start = Math.max(0, idx - 30);
          const end = Math.min(lines.length - 1, idx + 30);
          for (let i = start; i <= end; i++) selectedLines.add(i);
        }

        if (lines.length <= 350) {
          summaries.push(`--- File: ${filePath} (${lines.length} lines, FULL) ---\n${content}`);
        } else {
          const sorted = Array.from(selectedLines).sort((a, b) => a - b);
          let excerpt = '';
          let prev = -1;
          for (const idx of sorted) {
            if (prev !== -1 && idx > prev + 1) {
              excerpt += `\n... [lines ${prev + 2}-${idx} omitted] ...\n`;
            }
            excerpt += `L${idx + 1}: ${lines[idx]}\n`;
            prev = idx;
          }
          summaries.push(`--- File: ${filePath} (${lines.length} lines, EXCERPT WITH MATCHES) ---\n${excerpt}`);
        }
      } else {
        summaries.push(`--- File: ${filePath} (${lines.length} lines) ---\n${content.slice(0, 1500)}\n... [truncated]`);
      }
    }

    return summaries.join('\n\n');
  }

  /**
   * Robust surgical replacement supporting exact, normalized line-ending,
   * and whitespace-tolerant matching.
   */
  public applyReplacement(content: string, findText: string, replaceText: string): string {
    // 1. Direct exact match
    if (content.includes(findText)) {
      return content.replace(findText, replaceText);
    }

    // 2. Line ending normalization (\r\n vs \n)
    const normContent = content.replace(/\r\n/g, '\n');
    const normFind = findText.replace(/\r\n/g, '\n');
    const normReplace = replaceText.replace(/\r\n/g, '\n');

    if (normContent.includes(normFind)) {
      return normContent.replace(normFind, normReplace);
    }

    // 3. Line-by-line whitespace-trimmed match
    const contentLines = normContent.split('\n');
    const findLines = normFind.split('\n');

    while (findLines.length > 0 && findLines[findLines.length - 1].trim() === '') {
      findLines.pop();
    }
    while (findLines.length > 0 && findLines[0].trim() === '') {
      findLines.shift();
    }

    if (findLines.length > 0) {
      const trimmedFindLines = findLines.map(l => l.trimEnd());
      for (let i = 0; i <= contentLines.length - trimmedFindLines.length; i++) {
        let match = true;
        for (let j = 0; j < trimmedFindLines.length; j++) {
          if (contentLines[i + j].trimEnd() !== trimmedFindLines[j]) {
            match = false;
            break;
          }
        }
        if (match) {
          const before = contentLines.slice(0, i).join('\n');
          const after = contentLines.slice(i + trimmedFindLines.length).join('\n');
          const glueBefore = before.length > 0 ? '\n' : '';
          const glueAfter = after.length > 0 ? '\n' : '';
          return `${before}${glueBefore}${normReplace}${glueAfter}${after}`;
        }
      }
    }

    throw new Error(`Could not find search block in file. Target snippet: "${findText.slice(0, 60).trim()}..."`);
  }
}
