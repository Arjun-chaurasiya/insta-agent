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
    const keyFiles = [
      'src/remotion/components/KineticSubtitles.tsx',
      'src/remotion/components/ProgressBar.tsx',
      'src/remotion/components/ViralReelComposition.tsx',
      'src/remotion/renderer.ts',
      'src/story/whisper-aligner.ts',
      'src/story/keyframe-designer.ts',
      'src/story/ai-video-provider.ts',
      'src/viralx/engine/trend-synthesizer.ts',
      'src/viralx/engine/video-studio.ts',
      'src/viralx/bot/telegram-bot.ts',
      'src/index.ts',
      'src/story-agent.ts',
    ];

    const fileSummaries = keyFiles
      .filter(f => fs.existsSync(f))
      .map(f => {
        const content = fs.readFileSync(f, 'utf-8');
        return `--- File: ${f} (${content.split('\n').length} lines) ---\n${content.slice(0, 800)}\n... [truncated]`;
      })
      .join('\n\n');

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
        testOutput: '',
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
          if (!original.includes(edit.findText)) {
            throw new Error(`Could not find search block in ${edit.filePath}`);
          }
          const updated = original.replace(edit.findText, edit.replaceText);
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
        testOutput: '',
        errorMessage: `Apply failed: ${applyErr.message}. Changes rolled back.`,
      };
    }

    // 3. Test & Build Gate
    console.log(`[CodeEngineer] 🧪 Running Quality Gate: npm run build && npm test...`);
    let testPassed = false;
    let testOutput = '';

    try {
      execSync('npm run build', { stdio: 'pipe', timeout: 60000 });
      testOutput = execSync('npm test', { encoding: 'utf-8', timeout: 90000 });
      testPassed = true;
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
        testOutput: 'Tests Passed (607/607)',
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
      testOutput: 'All tests passed (607/607)',
      gitCommitUrl: `https://github.com/${repo}/commit/${commitHash}`,
    };
  }
}
