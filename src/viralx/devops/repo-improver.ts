import * as fs from 'fs';
import { execSync } from 'child_process';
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

  public autoFixAndCommit(description: string, modifiedFiles: string[]): boolean {
    console.log(`[ViralX DevOps] Verifying and applying autonomous commit: "${description}"...`);

    // Verify build
    try {
      execSync('npm run build', { stdio: 'pipe' });
    } catch (err: any) {
      console.error('[ViralX DevOps] Build verification failed! Aborting auto-commit.');
      this.logImprovement({
        id: `imp-${Date.now()}`,
        category: 'RELIABILITY',
        description,
        filesModified: modifiedFiles,
        testPassed: false,
        status: 'SKIPPED',
        timestamp: new Date().toISOString(),
      });
      return false;
    }

    // Stage only modified files (never .env or secrets)
    try {
      const safeFiles = modifiedFiles.filter(f => !f.includes('.env') && !f.includes('.git'));
      if (safeFiles.length === 0) return false;

      execSync(`git add ${safeFiles.join(' ')}`);
      execSync(`git commit -m "feat(viralx-auto): ${description}"`);

      this.logImprovement({
        id: `imp-${Date.now()}`,
        category: 'PERFORMANCE',
        description,
        filesModified: safeFiles,
        testPassed: true,
        status: 'COMMITTED',
        timestamp: new Date().toISOString(),
      });

      console.log(`[ViralX DevOps] Autonomous commit successful: "${description}"`);
      return true;
    } catch (gitErr: any) {
      console.warn('[ViralX DevOps] Git commit skipped or no changes to commit.');
      return false;
    }
  }
}
