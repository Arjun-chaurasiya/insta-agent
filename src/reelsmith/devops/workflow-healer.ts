import * as fs from 'fs';
import * as path from 'path';
import { execSync, execFileSync, spawn } from 'child_process';
import axios from 'axios';
import { CONFIG } from '../config.js';
import { redactSecrets, resolveInsideRepo } from '../bot/code-engineer.js';

/**
 * Healer may only touch src/, tests/ and package.json inside the repo.
 * .github/workflows is excluded by construction (GITHUB_TOKEN cannot push workflow files).
 */
export function isHealerEditablePath(filePath: string, root: string = process.cwd()): boolean {
  const fullPath = resolveInsideRepo(root, filePath);
  if (!fullPath) return false;
  const rel = path.relative(path.resolve(root), fullPath).split(path.sep).join('/');
  return rel === 'package.json' || rel.startsWith('src/') || rel.startsWith('tests/');
}

export interface WorkflowRun {
  id: number;
  name: string;
  head_branch: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  workflow_id: number;
  created_at: string;
  updated_at: string;
  run_attempt?: number;
  head_commit?: { message?: string };
}

export interface JobStep {
  name: string;
  status: string;
  conclusion: string | null;
  number: number;
}

export interface JobDetail {
  id: number;
  run_id: number;
  name: string;
  status: string;
  conclusion: string | null;
  steps?: JobStep[];
  html_url: string;
}

export interface FileFix {
  filePath: string;
  action: 'REPLACE_BLOCK' | 'REWRITE_FILE';
  searchString?: string;
  replacementString: string;
}

export interface DiagnosisResult {
  rootCause: string;
  category: 'MISSING_TOOL' | 'WORKFLOW_CONFIG' | 'TYPESCRIPT_BUG' | 'DEPENDENCY_ISSUE' | 'RUNTIME_EXCEPTION';
  diagnosisSummary: string;
  fixes: FileFix[];
  commandToValidate?: string;
}

export interface HealingSession {
  timestamp: string;
  triggerType: 'CI_WORKFLOW_RUN' | 'SCHEDULED_SCAN' | 'MANUAL_DISPATCH' | 'LOCAL_RUNNER';
  targetRunId?: string;
  workflowName?: string;
  failedStep?: string;
  errorSnippet?: string;
  diagnosis?: DiagnosisResult;
  fixApplied: boolean;
  validationPassed: boolean;
  rerunTriggered: boolean;
  details: string;
}

export class WorkflowHealer {
  private repo: string;
  private token: string;
  private logFile: string;
  private historyFile: string;
  private healedRunsFile: string;

  constructor() {
    this.repo = CONFIG.github.repository || 'Arjun-chaurasiya/insta-agent';
    this.token = CONFIG.github.token;
    this.logFile = path.resolve('reports/LATEST_HEALER_RUN.md');
    this.historyFile = path.resolve('data/reelsmith/healer_history.json');
    this.healedRunsFile = path.resolve('.github/healer_state.json');
    fs.mkdirSync(path.dirname(this.historyFile), { recursive: true });
    fs.mkdirSync(path.dirname(this.healedRunsFile), { recursive: true });
  }

  public getHealedRunIds(): number[] {
    if (fs.existsSync(this.healedRunsFile)) {
      try {
        return JSON.parse(fs.readFileSync(this.healedRunsFile, 'utf-8'));
      } catch {
        return [];
      }
    }
    return [];
  }

  public markRunHealed(runId: number): void {
    const list = this.getHealedRunIds();
    if (!list.includes(runId)) {
      list.push(runId);
      fs.writeFileSync(this.healedRunsFile, JSON.stringify(list.slice(-100), null, 2));
    }
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Reelsmith-Autonomous-Workflow-Healer',
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    return headers;
  }

  // ---------------------------------------------------------
  // 1. GitHub Actions REST API Utilities
  // ---------------------------------------------------------

  /**
   * Find recent failed runs in this repository.
   */
  public async getFailedWorkflowRuns(limit = 10): Promise<WorkflowRun[]> {
    if (!this.token) {
      console.warn('[WorkflowHealer] Warning: GH_TOKEN is not set. GitHub API calls may fail or be rate limited.');
    }

    try {
      const url = `https://api.github.com/repos/${this.repo}/actions/runs?status=failure&per_page=${limit}`;
      const res = await axios.get(url, { headers: this.getHeaders() });
      const runs = (res.data?.workflow_runs || []) as WorkflowRun[];

      const healedIds = new Set(this.getHealedRunIds());
      const now = Date.now();

      return runs.filter(r => {
        // 1. Exclude healer workflows to prevent recursive self-invocation
        const isHealer =
          r.name.toLowerCase().includes('healer') || r.name.toLowerCase().includes('workflow-healer');
        if (isHealer) return false;

        // 2. Only consider runs that failed in the last 2 hours (never heal ancient runs from days ago!)
        const runAgeMs = now - new Date(r.created_at).getTime();
        if (runAgeMs > 2 * 60 * 60 * 1000) return false;

        // 3. Never rerun a run that has already been attempted twice or more (circuit breaker)
        if (r.run_attempt && r.run_attempt >= 2) return false;

        // 4. Never heal a run that has already been marked healed
        if (healedIds.has(r.id)) return false;

        return true;
      });
    } catch (err: any) {
      console.error('[WorkflowHealer] Error querying GitHub failed runs:', err.response?.data || err.message);
      return [];
    }
  }

  /**
   * Fetch jobs for a specific workflow run.
   */
  public async getRunJobs(runId: number | string): Promise<JobDetail[]> {
    try {
      const url = `https://api.github.com/repos/${this.repo}/actions/runs/${runId}/jobs`;
      const res = await axios.get(url, { headers: this.getHeaders() });
      return (res.data?.jobs || []) as JobDetail[];
    } catch (err: any) {
      console.error(`[WorkflowHealer] Error fetching jobs for run ${runId}:`, err.response?.data || err.message);
      return [];
    }
  }

  /**
   * Fetch raw plaintext logs for a job.
   * Carefully follows GitHub's 302 redirect without sending Authorization headers to AWS S3.
   */
  public async getJobLogs(jobId: number | string): Promise<string> {
    try {
      const url = `https://api.github.com/repos/${this.repo}/actions/jobs/${jobId}/logs`;
      const redirectRes = await axios.get(url, {
        headers: this.getHeaders(),
        maxRedirects: 0,
        validateStatus: s => s === 302 || s === 200,
      });

      if (redirectRes.status === 302 && redirectRes.headers.location) {
        // Fetch raw log from redirect storage (AWS S3) without auth header
        const logRes = await axios.get(redirectRes.headers.location, {
          responseType: 'text',
        });
        return typeof logRes.data === 'string' ? logRes.data : JSON.stringify(logRes.data);
      } else if (redirectRes.status === 200) {
        return typeof redirectRes.data === 'string' ? redirectRes.data : JSON.stringify(redirectRes.data);
      }
    } catch (err: any) {
      console.warn(`[WorkflowHealer] Could not fetch logs for job ${jobId}:`, err.message);
    }
    return '';
  }

  /**
   * True only for real transient API/network failures. GitHub log lines start with timestamps
   * (e.g. "03:19:56.9429440Z") and checkout prints "Temporarily overriding HOME", so bare
   * digit or "temporar" matches misclassified almost every failure as transient.
   */
  public isTransientFailure(errorSnippet: string): boolean {
    const text = errorSnippet
      .split(/\r?\n/)
      .map(l => l.replace(/^.*?\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, ''))
      .filter(l => !/Temporarily overriding HOME/i.test(l))
      .join('\n');
    return /(status( code)?|http|error|code)\D{0,12}\b(429|500|502|503|504)\b|too many requests|service unavailable|high demand|quota exceeded|rate limit(ed)?|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up|timed out/i.test(text);
  }

  /**
   * Starts a NEW run of the workflow on the latest master. Re-running the failed run would replay
   * its old commit, so a fix the healer just pushed would never be exercised.
   */
  public async dispatchFreshRun(run: WorkflowRun): Promise<boolean> {
    try {
      await axios.post(
        `https://api.github.com/repos/${this.repo}/actions/workflows/${run.workflow_id}/dispatches`,
        { ref: 'master' },
        { headers: this.getHeaders() }
      );
      console.log(`[WorkflowHealer] ✓ Dispatched a fresh "${run.name}" run on latest master.`);
      return true;
    } catch (err: any) {
      console.warn(`[WorkflowHealer] Could not dispatch fresh run, falling back to rerun:`, err.response?.data?.message || err.message);
      return this.rerunWorkflowRun(run.id);
    }
  }

  /**
   * Request GitHub to rerun a failed workflow run.
   */
  public async rerunWorkflowRun(runId: number | string): Promise<boolean> {
    if (!this.token) {
      console.warn('[WorkflowHealer] Cannot rerun workflow: GH_TOKEN missing.');
      return false;
    }

    try {
      console.log(`[WorkflowHealer] Triggering rerun for run #${runId}...`);
      const url = `https://api.github.com/repos/${this.repo}/actions/runs/${runId}/rerun`;
      const res = await axios.post(url, {}, { headers: this.getHeaders() });
      if (res.status === 201 || res.status === 202 || res.status === 200) {
        console.log(`[WorkflowHealer] ✓ Rerun successfully initiated for run #${runId}!`);
        return true;
      }
    } catch (err: any) {
      console.warn(`[WorkflowHealer] Failed to rerun run #${runId} directly:`, err.response?.data || err.message);

      // Attempt fallback: rerun failed jobs only
      try {
        console.log(`[WorkflowHealer] Trying fallback: rerun-failed-jobs for run #${runId}...`);
        const fallbackUrl = `https://api.github.com/repos/${this.repo}/actions/runs/${runId}/rerun-failed-jobs`;
        const res = await axios.post(fallbackUrl, {}, { headers: this.getHeaders() });
        if (res.status === 201 || res.status === 202 || res.status === 200) {
          console.log(`[WorkflowHealer] ✓ Fallback rerun-failed-jobs initiated for run #${runId}!`);
          return true;
        }
      } catch (fbErr: any) {
        console.warn(`[WorkflowHealer] Fallback rerun also failed:`, fbErr.response?.data || fbErr.message);
      }
    }
    return false;
  }

  // ---------------------------------------------------------
  // 2. Log Analysis & Gemini AI Diagnosis
  // ---------------------------------------------------------

  /**
   * Extract high-signal error lines from raw job log output.
   */
  public extractErrorSnippet(rawLogs: string): string {
    if (!rawLogs) return 'No log text available.';

    const lines = rawLogs.split(/\r?\n/);
    const errorIndices: number[] = [];

    // Identify lines containing critical error indicators
    const errorKeywords = [
      'error',
      'failed',
      'fatal',
      'not found',
      'command failed',
      'exit code 1',
      'unhandledrejection',
      'typeerror',
      'syntaxerror',
      'cannot find module',
    ];

    for (let i = 0; i < lines.length; i++) {
      const lineLower = lines[i].toLowerCase();
      if (errorKeywords.some(k => lineLower.includes(k))) {
        errorIndices.push(i);
      }
    }

    if (errorIndices.length === 0) {
      // Return last 100 lines if no specific keyword matched
      return lines.slice(-100).join('\n');
    }

    // Capture context window around the last major cluster of errors
    const lastErrorIdx = errorIndices[errorIndices.length - 1];
    const startIdx = Math.max(0, lastErrorIdx - 60);
    const endIdx = Math.min(lines.length, lastErrorIdx + 30);

    return lines.slice(startIdx, endIdx).join('\n');
  }

  /**
   * Collect relevant file contents to provide context to Gemini AI.
   */
  private gatherRelevantContext(workflowName: string, errorSnippet: string): { files: Record<string, string> } {
    const files: Record<string, string> = {};

    // 1. Include package.json
    if (fs.existsSync('package.json')) {
      try {
        files['package.json'] = fs.readFileSync('package.json', 'utf-8');
      } catch {}
    }

    // 2. Include workflow files
    const workflowDir = path.resolve('.github/workflows');
    if (fs.existsSync(workflowDir)) {
      const wFiles = fs.readdirSync(workflowDir);
      for (const f of wFiles) {
        if (f.endsWith('.yml') || f.endsWith('.yaml')) {
          const filePath = path.join('.github/workflows', f);
          try {
            files[filePath] = fs.readFileSync(filePath, 'utf-8');
          } catch {}
        }
      }
    }

    // 3. Include source files referenced in error snippet or workflow
    const potentialSourceFiles = [
      'src/story-agent.ts',
      'src/index.ts',
      'src/reelsmith/config.ts',
      'src/reelsmith/orchestrator.ts',
      'src/reelsmith/devops/repo-improver.ts',
    ];

    for (const sf of potentialSourceFiles) {
      if (fs.existsSync(sf) && (errorSnippet.includes(path.basename(sf)) || files['package.json']?.includes(sf) || true)) {
        try {
          const content = fs.readFileSync(sf, 'utf-8');
          // Limit to first 12,000 characters to stay within efficient token limits
          files[sf] = content.slice(0, 12000);
        } catch {}
      }
    }

    return { files };
  }

  /**
   * Use Gemini AI to diagnose the failure and formulate an exact surgical fix.
   */
  public async diagnoseFailure(params: {
    workflowName: string;
    failedStep?: string;
    errorSnippet: string;
  }): Promise<DiagnosisResult | null> {
    if (!CONFIG.gemini.apiKey) {
      console.warn('[WorkflowHealer] Cannot diagnose: GEMINI_API_KEY is not configured.');
      return null;
    }

    const context = this.gatherRelevantContext(params.workflowName, params.errorSnippet);

    const prompt = `You are the Lead SRE and Autonomous Systems Engineer for this repository.
A workflow or agent execution has failed. Your mission is to analyze the failure details, pinpoint the exact root cause, and generate a surgical, working fix.

Failure Context:
- Workflow / Agent: ${params.workflowName}
- Failed Step: ${params.failedStep || 'Unknown / Build Step'}
- Error Snippet from Execution Logs:
\`\`\`
${params.errorSnippet.slice(0, 5000)}
\`\`\`

Repository File Context:
${Object.entries(context.files)
  .map(([fPath, content]) => `--- File: ${fPath} ---\n\`\`\`\n${content.slice(0, 4000)}\n\`\`\``)
  .join('\n\n')}

Your Task:
1. Identify why the command failed (e.g. missing CLI tool like ffprobe/ffmpeg on Ubuntu runner, missing dependency, syntax/type error, unhandled promise, path error, etc.).
2. Formulate the exact fix. You can fix either:
   - Workflow YAML (e.g., adding an installation step like 'sudo apt-get update && sudo apt-get install -y ffmpeg')
   - Source code (e.g., adding fallback handling, fixing imports or function calls)
   - package.json (e.g., adding a dependency or adjusting scripts)
3. For each fix, provide:
   - "filePath": relative path to file in repo
   - "action": "REPLACE_BLOCK" (preferred) or "REWRITE_FILE"
   - "searchString": exact block of lines to replace (copied VERBATIM from file)
   - "replacementString": new replacement code

Strict Constraints:
- Must NOT touch credentials or secrets.
- Must compile cleanly with TypeScript.
- Provide high-confidence, surgical changes.

Return strictly valid JSON:
{
  "rootCause": "Clear explanation of the failure cause",
  "category": "MISSING_TOOL" | "WORKFLOW_CONFIG" | "TYPESCRIPT_BUG" | "DEPENDENCY_ISSUE" | "RUNTIME_EXCEPTION",
  "diagnosisSummary": "One-sentence executive summary",
  "fixes": [
    {
      "filePath": "relative/path/to/file",
      "action": "REPLACE_BLOCK",
      "searchString": "exact block to replace",
      "replacementString": "improved replacement code"
    }
  ],
  "commandToValidate": "npm run build && npm test"
}`;

    const candidateModels = [
      CONFIG.gemini.model,
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-1.5-flash',
    ];
    const uniqueModels = Array.from(new Set(candidateModels));

    for (const model of uniqueModels) {
      try {
        console.log(`[WorkflowHealer] Attempting AI failure diagnosis via model: ${model}...`);
        const res = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${CONFIG.gemini.apiKey}`,
          {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          },
          { timeout: 35000 }
        );

        const parsedText = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!parsedText) continue;

        const result = JSON.parse(parsedText) as DiagnosisResult;
        return result;
      } catch (err: any) {
        console.warn(`[WorkflowHealer] Model ${model} diagnosis attempt note:`, err.response?.data?.error?.message || err.message);
      }
    }

    return null;
  }

  // ---------------------------------------------------------
  // 3. Applying Fixes and Verification
  // ---------------------------------------------------------

  /**
   * Surgically applies the diagnosed fixes to the workspace.
   */
  public applyFixes(fixes: FileFix[]): { success: boolean; modifiedFiles: string[] } {
    const modifiedFiles: string[] = [];
    const backups: Map<string, string> = new Map();

    try {
      for (const fix of fixes) {
        if (!isHealerEditablePath(fix.filePath)) {
          console.warn(`[WorkflowHealer] Refusing fix outside src/, tests/ or package.json: ${fix.filePath}`);
          continue;
        }
        const fullPath = path.resolve(fix.filePath);
        if (!fs.existsSync(fullPath) && fix.action !== 'REWRITE_FILE') {
          console.warn(`[WorkflowHealer] Target file does not exist: ${fix.filePath}`);
          continue;
        }

        const originalContent = fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf-8') : '';
        backups.set(fullPath, originalContent);

        if (fix.action === 'REPLACE_BLOCK' && fix.searchString) {
          if (!originalContent.includes(fix.searchString)) {
            // Try trimmed match
            const trimmedSearch = fix.searchString.trim();
            if (!originalContent.includes(trimmedSearch)) {
              console.warn(`[WorkflowHealer] searchString not found in ${fix.filePath}`);
              continue;
            }
            const updated = originalContent.replace(trimmedSearch, fix.replacementString);
            fs.writeFileSync(fullPath, updated);
            modifiedFiles.push(fix.filePath);
          } else {
            const updated = originalContent.replace(fix.searchString, fix.replacementString);
            fs.writeFileSync(fullPath, updated);
            modifiedFiles.push(fix.filePath);
          }
        } else if (fix.action === 'REWRITE_FILE') {
          fs.writeFileSync(fullPath, fix.replacementString);
          modifiedFiles.push(fix.filePath);
        }
      }

      return { success: modifiedFiles.length > 0, modifiedFiles };
    } catch (err: any) {
      console.error('[WorkflowHealer] Error applying fixes:', err.message);
      // Revert backups
      for (const [fPath, content] of backups.entries()) {
        fs.writeFileSync(fPath, content);
      }
      return { success: false, modifiedFiles: [] };
    }
  }

  /**
   * Run validation gate (build + test suite).
   */
  public validateWorkspace(): boolean {
    console.log('[WorkflowHealer] Running validation gate: npm run build && npm test...');
    try {
      execSync('npm run build', { stdio: 'pipe' });
      execSync('npm test', { stdio: 'pipe' });
      console.log('[WorkflowHealer] ✓ Validation passed! Workspace is fully functional.');
      return true;
    } catch (err: any) {
      console.warn('[WorkflowHealer] ✗ Validation failed:', err.message);
      return false;
    }
  }

  /**
   * Commit and push the applied fix to GitHub master.
   */
  public commitAndPushFix(commitMessage: string, files: string[]): boolean {
    try {
      execSync('git config user.name "github-actions[bot]" || true');
      execSync('git config user.email "github-actions[bot]@users.noreply.github.com" || true');

      // No shell: file paths come from the model. Commit first so the rebase runs on a clean tree.
      execFileSync('git', ['add', '--', ...files], { stdio: 'pipe' });
      execFileSync('git', ['commit', '-F', '-'], { input: commitMessage, stdio: ['pipe', 'pipe', 'pipe'] });

      const remote = this.token && this.repo ? `https://x-access-token:${this.token}@github.com/${this.repo}.git` : 'origin';
      execFileSync('git', ['pull', '--rebase', remote, 'master'], { stdio: 'pipe' });
      execFileSync('git', ['push', remote, 'HEAD:master'], { stdio: 'pipe' });

      console.log('[WorkflowHealer] ✓ Successfully pushed fix to GitHub master!');
      return true;
    } catch (err: any) {
      console.warn('[WorkflowHealer] Git commit/push failed:', redactSecrets(`${err.message}\n${err.stderr?.toString() || ''}`));
      try { execFileSync('git', ['rebase', '--abort'], { stdio: 'ignore' }); } catch {}
      return false;
    }
  }

  // ---------------------------------------------------------
  // 4. Reporting & History
  // ---------------------------------------------------------

  public recordSession(session: HealingSession): void {
    let history: HealingSession[] = [];
    if (fs.existsSync(this.historyFile)) {
      try {
        history = JSON.parse(fs.readFileSync(this.historyFile, 'utf-8'));
      } catch {}
    }
    history.unshift(session);
    fs.writeFileSync(this.historyFile, JSON.stringify(history.slice(0, 50), null, 2));

    const md = `# 🛡️ Reelsmith Autonomous Workflow Healer Report
**Run Timestamp:** ${session.timestamp}
**Trigger Mode:** \`${session.triggerType}\`
${session.workflowName ? `**Target Workflow:** ${session.workflowName}` : ''}
${session.targetRunId ? `**Target Run ID:** [#${session.targetRunId}](https://github.com/${this.repo}/actions/runs/${session.targetRunId})` : ''}

---

### 🔍 Failure Diagnosis
- **Category:** \`${session.diagnosis?.category || 'UNKNOWN'}\`
- **Summary:** ${session.diagnosis?.diagnosisSummary || 'No diagnosis generated'}
- **Root Cause:** ${session.diagnosis?.rootCause || 'N/A'}
- **Failed Step:** \`${session.failedStep || 'Unknown'}\`

### 🛠️ Repair Actions
- **Fix Applied:** ${session.fixApplied ? '✅ YES' : '❌ NO'}
- **Validation (Build & Tests):** ${session.validationPassed ? '✅ PASSED' : '❌ FAILED'}
- **Rerun Triggered:** ${session.rerunTriggered ? '✅ YES' : '❌ NO'}
- **Modified Files:** ${session.diagnosis?.fixes.map(f => `\`${f.filePath}\``).join(', ') || 'None'}

### 📋 Executive Details
${session.details}

---
*Generated autonomously by Reelsmith Workflow Healer & Self-Repair Agent.*
`;

    fs.writeFileSync(this.logFile, md);
  }

  // ---------------------------------------------------------
  // 5. Main Orchestration Modes
  // ---------------------------------------------------------

  /**
   * Diagnoses, repairs, tests, commits, and triggers a rerun for a specific failed workflow run.
   */
  public async healRun(
    targetRun: WorkflowRun,
    triggerType: 'CI_WORKFLOW_RUN' | 'SCHEDULED_SCAN' | 'MANUAL_DISPATCH' = 'SCHEDULED_SCAN'
  ): Promise<HealingSession> {
    console.log(`[WorkflowHealer] Diagnosing failed run: #${targetRun.id} ("${targetRun.name}")`);

    // 1. Fetch jobs
    const jobs = await this.getRunJobs(targetRun.id);
    const failedJob = jobs.find(j => j.conclusion === 'failure') || jobs[0];

    let failedStepName = 'Execution Step';
    if (failedJob?.steps) {
      const failedStep = failedJob.steps.find(s => s.conclusion === 'failure');
      if (failedStep) failedStepName = failedStep.name;
    }

    // 2. Fetch logs
    let rawLogs = '';
    if (failedJob) {
      rawLogs = await this.getJobLogs(failedJob.id);
    }

    const errorSnippet = this.extractErrorSnippet(rawLogs);
    console.log(`\n--- Extracted Error Trace (${errorSnippet.split('\n').length} lines) ---`);
    console.log(errorSnippet.slice(0, 600) + '...\n');

    // 2b. Check for transient external API / network / capacity spikes (e.g. 503 high demand, 429 rate limit, timeouts)
    const attempt = targetRun.run_attempt || 1;
    const onHealerFix = /^fix\(healer\)/.test(targetRun.head_commit?.message || '');
    if (onHealerFix && attempt === 1 && !this.isTransientFailure(errorSnippet)) {
      // The healer's own last fix did not work: stop here instead of looping fix -> fail -> fix
      console.log(`[WorkflowHealer] Run #${targetRun.id} failed on a healer fix commit. Not auto-fixing again; needs a human.`);
      const session: HealingSession = {
        timestamp: new Date().toISOString(),
        triggerType,
        targetRunId: String(targetRun.id),
        workflowName: targetRun.name,
        failedStep: failedStepName,
        errorSnippet: errorSnippet.slice(0, 1000),
        fixApplied: false,
        validationPassed: false,
        rerunTriggered: false,
        details: 'Previous healer fix did not resolve the failure. Stopped to avoid a fix loop; manual attention needed.',
      };
      this.markRunHealed(targetRun.id);
      this.recordSession(session);
      return session;
    }

    const isTransient = attempt === 1 && this.isTransientFailure(errorSnippet);
    if (isTransient) {
      console.log(`[WorkflowHealer] ⚡ Detected transient API / capacity spike in run #${targetRun.id}.`);
      console.log(`[WorkflowHealer] Triggering automated GitHub Actions rerun until execution succeeds...`);
      const rerunSuccess = await this.rerunWorkflowRun(targetRun.id);

      const session: HealingSession = {
        timestamp: new Date().toISOString(),
        triggerType,
        targetRunId: String(targetRun.id),
        workflowName: targetRun.name,
        failedStep: failedStepName,
        errorSnippet: errorSnippet.slice(0, 1000),
        fixApplied: false,
        validationPassed: true,
        rerunTriggered: rerunSuccess,
        details: `Transient external API/capacity failure detected (${errorSnippet.slice(0, 150)}...). Automatically triggered GitHub Actions rerun.`,
      };
      // Not marked healed: if the retry (attempt 2) fails too, that failure gets a real diagnosis
      this.recordSession(session);
      return session;
    }

    // 3. Diagnose with Gemini
    console.log('[WorkflowHealer] Consulting Gemini AI for root-cause diagnosis and code repair...');
    const diagnosis = await this.diagnoseFailure({
      workflowName: targetRun.name,
      failedStep: failedStepName,
      errorSnippet,
    });

    if (!diagnosis) {
      // A blind rerun only helps the first time; after that it just repeats the same failure
      const rerunSuccess = attempt === 1 ? await this.rerunWorkflowRun(targetRun.id) : false;
      console.log(`[WorkflowHealer] No code fix proposed for run #${targetRun.id}. Rerun triggered: ${rerunSuccess}`);
      const session: HealingSession = {
        timestamp: new Date().toISOString(),
        triggerType,
        targetRunId: String(targetRun.id),
        workflowName: targetRun.name,
        failedStep: failedStepName,
        errorSnippet: errorSnippet.slice(0, 1000),
        fixApplied: false,
        validationPassed: false,
        rerunTriggered: rerunSuccess,
        details: `Diagnosed without code changes. Triggered workflow rerun: ${rerunSuccess}`,
      };
      this.markRunHealed(targetRun.id);
      this.recordSession(session);
      return session;
    }

    console.log(`\n[WorkflowHealer] AI Diagnosis Complete!`);
    console.log(`Category: ${diagnosis.category}`);
    console.log(`Summary: ${diagnosis.diagnosisSummary}`);
    console.log(`Fixes Proposed: ${diagnosis.fixes.length} file(s)\n`);

    // 4. Apply fixes
    const { success, modifiedFiles } = this.applyFixes(diagnosis.fixes);

    let validated = false;
    let rerunSuccess = false;
    let pushFailed = false;

    if (success) {
      validated = this.validateWorkspace();

      if (validated) {
        // Commit and push
        const commitMsg = `fix(healer): auto-repair failure in ${targetRun.name} (run #${targetRun.id}) [skip ci]`;
        if (this.commitAndPushFix(commitMsg, modifiedFiles)) {
          // 5. Run the workflow again on the fixed master (a plain rerun would replay the old commit)
          rerunSuccess = await this.dispatchFreshRun(targetRun);
        } else {
          pushFailed = true;
          console.error(`[WorkflowHealer] Fix for run #${targetRun.id} was validated but not pushed; not re-running and not marking healed.`);
        }
      }
    }

    const session: HealingSession = {
      timestamp: new Date().toISOString(),
      triggerType,
      targetRunId: String(targetRun.id),
      workflowName: targetRun.name,
      failedStep: failedStepName,
      errorSnippet: errorSnippet.slice(0, 1000),
      diagnosis,
      fixApplied: success,
      validationPassed: validated,
      rerunTriggered: rerunSuccess,
      details: `Diagnosed: ${diagnosis.diagnosisSummary}. Applied fixes to [${modifiedFiles.join(', ')}]. ${pushFailed ? 'Push FAILED. ' : ''}Rerun triggered: ${rerunSuccess}.`,
    };

    if (!pushFailed) this.markRunHealed(targetRun.id);
    this.recordSession(session);
    return session;
  }

  /**
   * Mode A: GitHub Actions CI / Hourly Scan Mode.
   * Checks for failure on each 1-hour cycle (or specific runId), reads logs, fixes, commits & reruns.
   */
  public async healFromGitHub(specificRunId?: string): Promise<HealingSession> {
    console.log(`
============================================================
   🛡️ REELSMITH: AUTONOMOUS WORKFLOW HEALER & AUTO-RUNNER
============================================================
Repository: ${this.repo}
Target Run: ${specificRunId || 'Hourly Autonomous Failure Sweep'}
Cycle Time: ${new Date().toISOString()}
`);

    if (specificRunId) {
      const numId = parseInt(specificRunId, 10);
      const healedIds = new Set(this.getHealedRunIds());
      if (!isNaN(numId) && healedIds.has(numId)) {
        console.log(`[WorkflowHealer] Run #${specificRunId} has already been healed in a previous pass. Skipping.`);
        return {
          timestamp: new Date().toISOString(),
          triggerType: 'CI_WORKFLOW_RUN',
          targetRunId: specificRunId,
          fixApplied: false,
          validationPassed: true,
          rerunTriggered: false,
          details: `Run #${specificRunId} already processed. Recursion prevented.`,
        };
      }

      try {
        const res = await axios.get(`https://api.github.com/repos/${this.repo}/actions/runs/${specificRunId}`, {
          headers: this.getHeaders(),
        });
        const targetRun = res.data as WorkflowRun;
        if (targetRun.conclusion !== 'failure') {
          console.log(`[WorkflowHealer] Run #${specificRunId} concluded with "${targetRun.conclusion}". No healing required.`);
          return {
            timestamp: new Date().toISOString(),
            triggerType: 'CI_WORKFLOW_RUN',
            targetRunId: specificRunId,
            workflowName: targetRun.name,
            fixApplied: false,
            validationPassed: true,
            rerunTriggered: false,
            details: `Target run ended with non-failure status "${targetRun.conclusion}".`,
          };
        }
        return await this.healRun(targetRun, 'MANUAL_DISPATCH');
      } catch (err: any) {
        console.warn(`[WorkflowHealer] Could not fetch run #${specificRunId} directly:`, err.message);
      }
    }

    // Hourly Failure Sweep across all repository workflows
    const failedRuns = await this.getFailedWorkflowRuns(15);
    const healedIds = new Set(this.getHealedRunIds());
    const unhealedRuns = failedRuns.filter(r => !healedIds.has(r.id));

    if (unhealedRuns.length === 0) {
      console.log('[WorkflowHealer] ✨ Hourly Audit: All workflows are healthy! No unhealed failures detected.');
      const session: HealingSession = {
        timestamp: new Date().toISOString(),
        triggerType: 'SCHEDULED_SCAN',
        fixApplied: false,
        validationPassed: true,
        rerunTriggered: false,
        details: 'Hourly health check: Zero unhealed failed workflows in repository.',
      };
      this.recordSession(session);
      return session;
    }

    console.log(`[WorkflowHealer] Found ${unhealedRuns.length} unhealed failure(s). Processing distinct workflows...`);

    // Group by unique workflow name to heal latest failure per workflow
    const workflowsToHeal = new Map<string, WorkflowRun>();
    for (const run of unhealedRuns) {
      if (!workflowsToHeal.has(run.name)) {
        workflowsToHeal.set(run.name, run);
      }
    }

    let lastSession: HealingSession | undefined;
    for (const [wName, run] of workflowsToHeal.entries()) {
      console.log(`\n[WorkflowHealer] ---> Healing failure in "${wName}" (Run #${run.id})...`);
      lastSession = await this.healRun(run, 'SCHEDULED_SCAN');
    }

    return lastSession!;
  }

  /**
   * Mode B: Run & Auto-Heal Local Agent.
   * Runs an agent process directly; if it fails, diagnoses the error, applies fix, and re-executes!
   */
  public async runAndHealAgent(agentCommand: string): Promise<boolean> {
    console.log(`
============================================================
   🚀 REELSMITH: AGENT RUNNER WITH AUTO-HEALING & RETRY
============================================================
Command: ${agentCommand}
`);

    const runAgent = (): Promise<{ code: number; stdout: string; stderr: string }> => {
      return new Promise(resolve => {
        const child = spawn(agentCommand, { shell: true, stdio: ['inherit', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';

        child.stdout?.on('data', data => {
          const str = data.toString();
          process.stdout.write(str);
          stdout += str;
        });

        child.stderr?.on('data', data => {
          const str = data.toString();
          process.stderr.write(str);
          stderr += str;
        });

        child.on('close', code => {
          resolve({ code: code || 0, stdout, stderr });
        });
      });
    };

    // First attempt
    console.log(`[WorkflowHealer] Launching agent: "${agentCommand}"...`);
    const initialRun = await runAgent();

    if (initialRun.code === 0) {
      console.log(`\n[WorkflowHealer] ✓ Agent "${agentCommand}" completed successfully on first attempt!`);
      return true;
    }

    console.warn(`\n[WorkflowHealer] ⚠️ Agent failed with exit code ${initialRun.code}! Initiating auto-repair...`);
    const combinedOutput = `${initialRun.stdout}\n${initialRun.stderr}`;
    const errorSnippet = this.extractErrorSnippet(combinedOutput);

    // AI Diagnosis
    const diagnosis = await this.diagnoseFailure({
      workflowName: agentCommand,
      failedStep: 'Agent Execution',
      errorSnippet,
    });

    if (!diagnosis || diagnosis.fixes.length === 0) {
      console.error('[WorkflowHealer] Could not generate actionable fix for this failure.');
      return false;
    }

    console.log(`[WorkflowHealer] Applying AI fix for: ${diagnosis.diagnosisSummary}...`);
    const { success, modifiedFiles } = this.applyFixes(diagnosis.fixes);

    if (!success) {
      console.error('[WorkflowHealer] Failed to apply proposed fix.');
      return false;
    }

    const validated = this.validateWorkspace();
    if (!validated) {
      console.error('[WorkflowHealer] Validation gate failed after applying fix.');
      return false;
    }

    // Commit and push
    this.commitAndPushFix(`fix(healer): auto-repair runtime error in "${agentCommand}"`, modifiedFiles);

    // Re-execute the agent!
    console.log(`\n[WorkflowHealer] 🔄 Rerunning agent "${agentCommand}" with applied fix...`);
    const retryRun = await runAgent();

    if (retryRun.code === 0) {
      console.log(`\n[WorkflowHealer] 🎉 SUCCESS! Agent rerun passed cleanly after self-repair!`);
      return true;
    } else {
      console.error(`\n[WorkflowHealer] ❌ Agent failed again on retry with exit code ${retryRun.code}.`);
      return false;
    }
  }
}

// ---------------------------------------------------------
// CLI Entrypoint
// ---------------------------------------------------------
async function main() {
  const args = process.argv.slice(2);
  const healer = new WorkflowHealer();

  if (args.includes('--run')) {
    const runIdx = args.indexOf('--run');
    const target = args[runIdx + 1] || 'story';
    let cmd = 'npm run start:story';
    if (target === 'tech') cmd = 'npm run start';
    if (target === 'reelsmith') cmd = 'npm run reelsmith';
    if (target.startsWith('npm')) cmd = target;

    const ok = await healer.runAndHealAgent(cmd);
    process.exit(ok ? 0 : 1);
  } else if (args.includes('--run-id')) {
    const idIdx = args.indexOf('--run-id');
    const runId = args[idIdx + 1];
    await healer.healFromGitHub(runId);
  } else {
    // Default GitHub Actions CI healing mode
    const specificRunId = process.env.TRIGGER_RUN_ID;
    const triggerConclusion = process.env.TRIGGER_CONCLUSION;

    if (triggerConclusion && triggerConclusion !== 'failure') {
      console.log(
        `[WorkflowHealer] Workflow run #${specificRunId || ''} completed with status "${triggerConclusion}". No failure to heal. Exiting cleanly.`
      );
      process.exit(0);
    }

    await healer.healFromGitHub(specificRunId);
  }
}

if (process.argv[1] && process.argv[1].includes('workflow-healer')) {
  main().catch(err => {
    console.error('Fatal Workflow Healer error:', err);
    process.exit(1);
  });
}
