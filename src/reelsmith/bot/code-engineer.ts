import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { execSync, execFileSync } from 'child_process';
import axios from 'axios';
import { CONFIG } from '../config.js';

/** Masks credentials embedded in git remote URLs (x-access-token:<token>@, user:pass@). */
export function redactSecrets(text: string): string {
  return String(text ?? '')
    .replace(/x-access-token:[^@\s]+@/g, '***@')
    .replace(/(https?:\/\/)[^:@\s\/]+:[^@\s]+@/g, '$1***@');
}

/** Resolves a (model-supplied) relative path inside `root`; null if it escapes root or touches .git. */
export function resolveInsideRepo(root: string, filePath: string): string | null {
  const base = path.resolve(root);
  const fullPath = path.resolve(base, filePath);
  if (!fullPath.startsWith(base + path.sep) || fullPath.includes(`${path.sep}.git${path.sep}`)) return null;
  return fullPath;
}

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
  targetBranch?: string;
  /** Set when the change landed as a pull request (non-home repos). */
  prUrl?: string;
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

  /** Default repo (this bot's own) and the only owner /code may touch. */
  public get homeRepo(): string {
    return CONFIG.github.repository || 'Arjun-chaurasiya/insta-agent';
  }

  /**
   * Resolves the optional repo argument of /code ("my-repo" or "owner/my-repo").
   * Only repos of the home owner are allowed; returns null for unknown or foreign repos.
   */
  public resolveRepo(name: string | undefined): string | null {
    const owner = this.homeRepo.split('/')[0];
    if (!name) return this.homeRepo;
    if (!/^[\w.-]+(\/[\w.-]+)?$/.test(name)) return null;
    const full = name.includes('/') ? name : `${owner}/${name}`;
    return full.split('/')[0].toLowerCase() === owner.toLowerCase() ? full : null;
  }

  private githubToken(): string {
    if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
    try {
      return execSync('gh auth token 2>/dev/null', { encoding: 'utf-8' }).trim();
    } catch {
      return '';
    }
  }

  /**
   * Plans and executes a code change requested from Telegram, in a fresh clone of `repo`.
   * Home repo: build + tests must pass, then push to the default or specified branch (auto-deploys).
   * Other repos: push a branch and open a pull request for review.
   */
  public async executeInstruction(
    instruction: string,
    chatId: string | number,
    repo: string = this.homeRepo,
    targetBranch?: string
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

    const token = this.githubToken();
    if (!token) {
      return { success: false, summary: 'No GitHub token', modifiedFiles: [], testOutput: '', errorMessage: 'GH_TOKEN is not configured, so the repo cannot be cloned or pushed.' };
    }

    console.log(`\n[CodeEngineer] 🧑‍💻 Received Code Directive for ${repo}${targetBranch ? ` (branch: ${targetBranch})` : ''}: "${instruction}" from Chat ID ${chatId}`);
    const isHome = repo.toLowerCase() === this.homeRepo.toLowerCase();
    const remote = `https://x-access-token:${token}@github.com/${repo}.git`;
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-engineer-'));
    const run = (cmd: string, timeout = 120000) => execSync(cmd, { cwd: workDir, encoding: 'utf-8', stdio: 'pipe', timeout });
    const git = (args: string[], timeout = 120000) => execFileSync('git', args, { cwd: workDir, encoding: 'utf-8', stdio: 'pipe', timeout });
    const scrub = (text: string) => redactSecrets(text.split(token).join('***'));

    try {
      // 1. Fresh clone: the Cloud Run container has no .git, and other repos are not on disk at all
      try {
        execSync(`git clone --depth 30 "${remote}" "${workDir}"`, { stdio: 'pipe', timeout: 180000 });
      } catch (cloneErr: any) {
        return { success: false, summary: 'Clone failed', modifiedFiles: [], testOutput: '', errorMessage: `Could not clone ${repo}: ${scrub(cloneErr.stderr?.toString() || cloneErr.message).slice(0, 300)}` };
      }
      const defaultBranch = run('git rev-parse --abbrev-ref HEAD').trim();
      let activeBranch = defaultBranch;

      if (targetBranch) {
        try {
          git(['fetch', remote, `${targetBranch}:${targetBranch}`]);
          git(['checkout', targetBranch]);
          activeBranch = targetBranch;
          console.log(`[CodeEngineer] ✓ Checked out target branch: ${activeBranch}`);
        } catch (branchErr: any) {
          console.warn(`[CodeEngineer] Target branch "${targetBranch}" not found, staying on "${defaultBranch}":`, scrub(branchErr.message));
          activeBranch = defaultBranch;
        }
      }

      // 2. Plan with the repo's own context
      const plan = await this.planEdits(instruction, repo, this.gatherContext(instruction, workDir));
      if ('error' in plan) {
        return { success: false, summary: 'No edits proposed', modifiedFiles: [], testOutput: 'N/A (No edits planned)', errorMessage: plan.error };
      }
      console.log(`[CodeEngineer] Plan formulated: "${plan.summary}"`);

      // 3. Apply edits inside the clone only
      const modifiedFiles: string[] = [];
      try {
        for (const edit of plan.edits) {
          const fullPath = resolveInsideRepo(workDir, edit.filePath);
          if (!fullPath) {
            throw new Error(`Refusing to edit outside the repo: ${edit.filePath}`);
          }
          if (edit.action === 'REPLACE' && edit.findText && edit.replaceText !== undefined) {
            if (!fs.existsSync(fullPath)) throw new Error(`Target file does not exist: ${edit.filePath}`);
            fs.writeFileSync(fullPath, this.applyReplacement(fs.readFileSync(fullPath, 'utf-8'), edit.findText, edit.replaceText), 'utf-8');
          } else if (edit.action === 'WRITE' && edit.fullContent !== undefined) {
            fs.mkdirSync(path.dirname(fullPath), { recursive: true });
            fs.writeFileSync(fullPath, edit.fullContent, 'utf-8');
          } else {
            continue;
          }
          modifiedFiles.push(edit.filePath);
          console.log(`[CodeEngineer] ✓ Edited ${edit.filePath}`);
        }
      } catch (applyErr: any) {
        return { success: false, summary: plan.summary, modifiedFiles: [], testOutput: 'N/A (Apply failed before test execution)', errorMessage: `Apply failed: ${applyErr.message}. Nothing was pushed.` };
      }
      if (modifiedFiles.length === 0) {
        return { success: false, summary: plan.summary, modifiedFiles: [], testOutput: 'N/A', errorMessage: 'The plan contained no applicable edits.' };
      }

      // 4. Quality gate with the repo's own scripts
      let testOutput = 'No package.json: no automated build/test gate for this repo';
      if (fs.existsSync(path.join(workDir, 'package.json'))) {
        try {
          const lock = path.join(workDir, 'package-lock.json');
          const ownLock = path.resolve('package-lock.json');
          if (fs.existsSync(lock) && fs.existsSync(ownLock) && fs.readFileSync(lock, 'utf-8') === fs.readFileSync(ownLock, 'utf-8') && fs.existsSync(path.resolve('node_modules'))) {
            fs.symlinkSync(path.resolve('node_modules'), path.join(workDir, 'node_modules')); // same lockfile: reuse installed deps (saves RAM-backed /tmp)
          } else {
            run(fs.existsSync(lock) ? 'npm ci' : 'npm install', 600000);
          }
          run('npm run build --if-present', 300000);
          const out = run('npm test --if-present', 900000);
          const passMatch = out.match(/TEST SUMMARY:\s*(\d+)\s*PASSED/i);
          testOutput = passMatch ? `All tests passed (${passMatch[1]})` : 'Build and tests passed';
        } catch (testErr: any) {
          const errorMsg = (testErr.stdout?.toString() || '') + (testErr.stderr?.toString() || '') + testErr.message;
          return {
            success: false,
            summary: plan.summary,
            modifiedFiles,
            testOutput: scrub(errorMsg).slice(-400),
            errorMessage: `Quality Gate Failed (build or tests). Nothing was pushed to ${repo}.`,
          };
        }
      } else if (isHome) {
        return { success: false, summary: plan.summary, modifiedFiles, testOutput, errorMessage: 'Home repo has no package.json; refusing to push untested code.' };
      }

      // 5. Commit and land: master for the home repo, pull request elsewhere
      run('git config user.name "Reelsmith Telegram Bot" && git config user.email "viralx-bot@users.noreply.github.com"');
      git(['add', '--', ...modifiedFiles]);
      const commitMsgFile = path.join(workDir, '.git', 'TELEGRAM_COMMIT_MSG');
      fs.writeFileSync(commitMsgFile, plan.commitMessage || `feat: ${plan.summary}`);
      run(`git commit -F "${commitMsgFile}"`);
      const commitHash = run('git rev-parse --short HEAD').trim();

      // Clean leftover build/test artifacts so git tree is 100% clean for pull/rebase
      run('git reset --hard HEAD');
      run('git clean -fd');

      try {
        if (isHome) {
          try {
            git(['pull', '--rebase', remote, activeBranch]); // another push may have landed meanwhile
            git(['push', remote, `HEAD:${activeBranch}`]);
            console.log(`[CodeEngineer] ✓ Pushed ${commitHash} to ${repo}@${activeBranch}`);
            return {
              success: true,
              summary: plan.summary,
              commitHash: run('git rev-parse --short HEAD').trim(),
              commitMessage: plan.commitMessage,
              modifiedFiles,
              testOutput,
              targetBranch: activeBranch,
              gitCommitUrl: `https://github.com/${repo}/commit/${run('git rev-parse HEAD').trim()}`,
            };
          } catch (directPushErr: any) {
            console.warn(`[CodeEngineer] Direct push to ${activeBranch} failed (${scrub(directPushErr.message)}). Falling back to PR branch...`);
            try { run('git rebase --abort'); } catch {}
          }
        }

        const branch = `bot/code-${Date.now()}`;
        git(['push', remote, `HEAD:refs/heads/${branch}`]);
        const bodyFile = path.join(workDir, '.git', 'TELEGRAM_PR_BODY');
        fs.writeFileSync(bodyFile, `Requested from Telegram:\n\n> ${instruction}\n\n${plan.summary}\n\nQuality gate: ${testOutput}`);
        const prUrl = execFileSync(
          'gh',
          ['pr', 'create', '--repo', repo, '--base', activeBranch, '--head', branch, '--title', plan.commitMessage || plan.summary, '--body-file', bodyFile],
          { encoding: 'utf-8', stdio: 'pipe', timeout: 60000, env: { ...process.env, GH_TOKEN: token } }
        ).trim();
        console.log(`[CodeEngineer] ✓ Opened PR ${prUrl}`);
        return { success: true, summary: plan.summary, commitHash, commitMessage: plan.commitMessage, modifiedFiles, testOutput, targetBranch: activeBranch, gitCommitUrl: prUrl, prUrl };
      } catch (gitErr: any) {
        return {
          success: false,
          summary: plan.summary,
          commitHash,
          modifiedFiles,
          testOutput,
          targetBranch: activeBranch,
          errorMessage: `Tests passed but pushing to ${repo} failed: ${scrub(gitErr.stderr?.toString() || gitErr.message).slice(0, 300)}`,
        };
      }
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }

  private async planEdits(instruction: string, repo: string, fileSummaries: string): Promise<CodeEditPlan | { error: string }> {
    const prompt = `You are a Principal Software Engineer working on the GitHub repository "${repo}".
User Request via Telegram: "${instruction}"

Repository files and relevant excerpts:
${fileSummaries}

TASK:
Formulate surgical, precise code changes to fulfill the user's request.
Return STRICT JSON matching this schema:
{
  "summary": "1-sentence summary of what you are changing",
  "commitMessage": "feat/fix/refactor: descriptive commit message matching conventional commits",
  "targetFiles": ["path/in/repo"],
  "edits": [
    {
      "filePath": "path/in/repo",
      "action": "REPLACE",
      "findText": "exact literal string to find",
      "replaceText": "exact literal string to replace with"
    }
  ]
}

RULES:
- Paths are relative to the repository root.
- "REPLACE": "findText" must be an EXACT, literal substring from the file (2-4 lines of context so it matches uniquely).
- "WRITE": only for creating a NEW file; give its complete content in "fullContent".
- Keep the language, style and imports of the surrounding code valid.
- Never delete required types or break existing test suites.`;

    const candidateModels = [
      this.model,
      'gemini-3.1-flash-lite',
      'gemini-3.1-flash-lite-preview',
      'gemini-3-flash-preview',
      'gemini-flash-latest',
    ];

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
          { timeout: 90000 }
        );

        let raw = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) {
          raw = raw.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
          const plan = JSON.parse(raw) as CodeEditPlan;
          if (plan?.edits?.length) return plan;
          lastError = 'Model returned no edits.';
        }
      } catch (err: any) {
        lastError = err.response?.data?.error?.message || err.message;
        console.warn(`[CodeEngineer] Model ${modelName} note:`, lastError);
        if (err.response?.status === 429) {
          await new Promise(r => setTimeout(r, 1500));
        }
      }
    }
    return { error: `AI Planning error: ${lastError || 'Could not determine exact file modifications for this instruction.'}` };
  }

  /**
   * Builds the model's view of a repo: the file list plus full content or keyword excerpts
   * of the files most relevant to the instruction.
   */
  public gatherContext(instruction: string, repoDir: string = process.cwd()): string {
    let allFiles: string[] = [];
    try {
      allFiles = execSync('git ls-files', { cwd: repoDir, encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 }).split('\n').filter(Boolean);
    } catch {}
    const textFiles = allFiles.filter(f => /\.(ts|tsx|js|jsx|mjs|cjs|json|ya?ml|md|py|java|kt|go|rs|rb|php|cs|swift|html|css|scss|sh|sql|toml|gradle|xml|properties)$|(^|\/)Dockerfile$/i.test(f) && !/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f));

    const mentioned = (instruction.match(/[\w\-./]+\.[a-z]{1,5}/gi) || [])
      .map(m => allFiles.find(f => f === m || f.endsWith(`/${m}`) || f.endsWith(m)) || m)
      .filter(f => fs.existsSync(path.join(repoDir, f)));

    // Check if the instruction references a GitHub Actions run URL (e.g. actions/runs/12345678)
    const runMatch = instruction.match(/actions\/runs\/(\d+)/i);
    let runLogHeader = '';
    if (runMatch) {
      const runId = runMatch[1];
      try {
        console.log(`[CodeEngineer] Detected GitHub Actions run ${runId} in instruction. Fetching failed logs...`);
        const token = this.githubToken();
        const logOutput = execSync(`gh run view ${runId} --log-failed`, {
          encoding: 'utf-8',
          stdio: 'pipe',
          timeout: 20000,
          env: { ...process.env, GH_TOKEN: token || process.env.GH_TOKEN },
        });
        if (logOutput && logOutput.trim().length > 0) {
          const logTail = logOutput.split('\n').slice(-150).join('\n');
          runLogHeader = `--- GitHub Actions Run #${runId} Failed Log Tail ---\n${logTail}\n\n`;
          // Extract mentioned source files from the failed stack trace
          const traceFiles = (logTail.match(/(?:at\s+.*\()?(?:[a-zA-Z0-9_\-./]+\/)?([a-zA-Z0-9_\-./]+\.[jt]sx?)(?::\d+)?/g) || [])
            .map(m => m.replace(/^at\s+.*\(?/, '').replace(/:\d+.*$/, '').trim())
            .filter(f => allFiles.some(af => af.endsWith(f)));
          for (const tf of traceFiles) {
            const match = allFiles.find(af => af.endsWith(tf));
            if (match && !mentioned.includes(match)) mentioned.push(match);
          }
        }
      } catch (err: any) {
        console.warn(`[CodeEngineer] Note: could not fetch run log for ${runId}:`, redactSecrets(err.message));
      }
    }

    const tokens = instruction
      .replace(/[^\w\s\-.]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 4 && !['from', 'this', 'with', 'that', 'have', 'error', 'command', 'change', 'make', 'should', 'please'].includes(t.toLowerCase()))
      .map(t => t.toLowerCase());

    // Rank files by how many instruction keywords appear in their path and content
    const scored: { file: string; score: number; lines: string[] }[] = [];
    for (const f of textFiles) {
      const full = path.join(repoDir, f);
      let content = '';
      try {
        if (fs.statSync(full).size > 400_000) continue;
        content = fs.readFileSync(full, 'utf-8');
      } catch {
        continue;
      }
      const lower = content.toLowerCase();
      const score = tokens.reduce((s, t) => s + (lower.includes(t) ? 1 : 0) + (f.toLowerCase().includes(t) ? 2 : 0), 0);
      if (score > 0 || mentioned.includes(f)) scored.push({ file: f, score: mentioned.includes(f) ? 1000 : score, lines: content.split('\n') });
    }
    scored.sort((a, b) => b.score - a.score);

    const summaries = [
      ...(runLogHeader ? [runLogHeader] : []),
      `--- Repository file list (${allFiles.length} files) ---\n${allFiles.slice(0, 400).join('\n')}${allFiles.length > 400 ? '\n... [more files omitted]' : ''}`,
    ];
    for (const { file, lines } of scored.slice(0, 8)) {
      if (lines.length <= 350) {
        summaries.push(`--- File: ${file} (${lines.length} lines, FULL) ---\n${lines.join('\n')}`);
        continue;
      }
      const selected = new Set<number>();
      for (let i = 0; i < 25; i++) selected.add(i);
      lines.forEach((line, i) => {
        if (tokens.some(t => line.toLowerCase().includes(t))) {
          for (let k = Math.max(0, i - 30); k <= Math.min(lines.length - 1, i + 30); k++) selected.add(k);
        }
      });
      let excerpt = '';
      let prev = -1;
      for (const idx of Array.from(selected).sort((a, b) => a - b)) {
        if (prev !== -1 && idx > prev + 1) excerpt += `\n... [lines ${prev + 2}-${idx} omitted] ...\n`;
        excerpt += `L${idx + 1}: ${lines[idx]}\n`;
        prev = idx;
      }
      summaries.push(`--- File: ${file} (${lines.length} lines, EXCERPT WITH MATCHES) ---\n${excerpt}`);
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

      // 4. Indentation-agnostic match (both sides trimmed of leading & trailing whitespace)
      const fullyTrimmedFind = findLines.map(l => l.trim()).filter(Boolean);
      if (fullyTrimmedFind.length > 0) {
        for (let i = 0; i <= contentLines.length - fullyTrimmedFind.length; i++) {
          let match = true;
          for (let j = 0; j < fullyTrimmedFind.length; j++) {
            if (contentLines[i + j].trim() !== fullyTrimmedFind[j]) {
              match = false;
              break;
            }
          }
          if (match) {
            const before = contentLines.slice(0, i).join('\n');
            const after = contentLines.slice(i + fullyTrimmedFind.length).join('\n');
            const glueBefore = before.length > 0 ? '\n' : '';
            const glueAfter = after.length > 0 ? '\n' : '';
            return `${before}${glueBefore}${normReplace}${glueAfter}${after}`;
          }
        }
      }
    }

    throw new Error(`Could not find search block in file. Target snippet: "${findText.slice(0, 60).trim()}..."`);
  }
}
