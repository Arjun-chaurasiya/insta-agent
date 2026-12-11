import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from './config.js';
import { PerformanceAnalyzer } from './analyzer/performance.js';
import { TrendScout } from './research/trend-scout.js';
import { LearningMatrix } from './growth/learning-matrix.js';
import { RepoImprover } from './devops/repo-improver.js';
import { startDashboardServer } from './dashboard/server.js';
import { ChannelAudit, ContentOpportunity } from './types.js';

export class ReelsmithOrchestrator {
  private analyzer = new PerformanceAnalyzer();
  private trendScout = new TrendScout();
  private learningMatrix = new LearningMatrix();
  private repoImprover = new RepoImprover();

  public async runFullStrategyCycle(): Promise<void> {
    console.log(`
============================================================
   🚀 REELSMITH: AI CONTENT STRATEGIST & GROWTH ENGINE
============================================================
Time: ${new Date().toLocaleString()}
Status: Active Autonomous Strategy Session
`);

    const audits: ChannelAudit[] = [];
    const opportunities: ContentOpportunity[] = [];

    // 1. Audit Channel A: Tech & Memes (@officeseghartak97)
    const techAcc = CONFIG.accounts.tech;
    if (techAcc.accessToken && techAcc.igUserId) {
      const techAudit = await this.analyzer.analyzeChannel(
        'TECH_MEME_CHANNEL',
        techAcc.handle,
        techAcc.igUserId,
        techAcc.accessToken
      );
      audits.push(techAudit);

      const techOpps = await this.trendScout.discoverOpportunities('TECH_MEME_CHANNEL');
      opportunities.push(...techOpps);
    }

    // 2. Audit Channel B: Hindi Stories (@kahanikiduniya58)
    const storyAcc = CONFIG.accounts.story;
    if (storyAcc.accessToken && storyAcc.igUserId) {
      const storyAudit = await this.analyzer.analyzeChannel(
        'STORY_CHANNEL',
        storyAcc.handle,
        storyAcc.igUserId,
        storyAcc.accessToken
      );
      audits.push(storyAudit);

      const storyOpps = await this.trendScout.discoverOpportunities('STORY_CHANNEL');
      opportunities.push(...storyOpps);
    }

    // 3. Update Learning Matrix
    const allRecommendations = audits.flatMap(a => a.strategicRecommendations);
    this.learningMatrix.updateFromAudit(audits, allRecommendations);
    const knowledge = this.learningMatrix.getKnowledge();

    // 4. Run DevOps Health Audit
    const repoAudit = this.repoImprover.runAudit();

    // 5. Generate Executive Growth Report
    this.renderCliDashboard(audits, opportunities, knowledge, repoAudit);
    this.saveMarkdownReport(audits, opportunities, repoAudit);
  }

  private renderCliDashboard(
    audits: ChannelAudit[],
    opportunities: ContentOpportunity[],
    knowledge: any,
    repoAudit: any
  ): void {
    console.log(`
------------------------------------------------------------
📊 CHANNEL AUDIT & REAL METRICS
------------------------------------------------------------`);
    for (const a of audits) {
      console.log(`\n• Channel: ${a.handle} (${a.channel})`);
      console.log(`  - Posts Sampled: ${a.totalPostsSampled}`);
      console.log(`  - Total Likes: ${a.totalLikes} | Total Comments: ${a.totalComments}`);
      console.log(`  - Avg Engagement / Post: ${a.avgEngagementRate.toFixed(1)}`);
      if (a.topPost) {
        console.log(`  - 🏆 Top Post: "${a.topPost.hookLine.slice(0, 50)}..." (${a.topPost.likeCount} likes)`);
      }
      console.log(`  - Strategic Directives:`);
      a.strategicRecommendations.forEach(rec => console.log(`     * ${rec}`));
    }

    console.log(`
------------------------------------------------------------
🧠 REELSMITH LEARNING MATRIX (PERSISTENT MEMORY)
------------------------------------------------------------
- Total Strategy Audits: ${knowledge.totalAuditsRun}
- Best Performing Hook Style: ${knowledge.winningPatterns.bestPerformingHookStyle}
- Preferred Format: ${knowledge.winningPatterns.bestPerformingFormat}
- Trigger Words: ${knowledge.winningPatterns.topAudienceTriggerWords.join(', ')}
- Active Core Rules:
${knowledge.strategicRules.map((r: string) => `  * ${r}`).join('\n')}`);

    console.log(`
------------------------------------------------------------
🔥 FRESH VIRAL OPPORTUNITIES & A/B HOOKS
------------------------------------------------------------`);
    opportunities.forEach((opp, i) => {
      console.log(`\n[${i + 1}] Topic: "${opp.topic}" (${opp.targetChannel})`);
      console.log(`    Format: ${opp.suggestedFormat} | Virality Potential: ${opp.estimatedViralityScore}/100`);
      console.log(`    Why: ${opp.whyItCouldGoViral}`);
      console.log(`    Hook A (Curiosity): "${opp.hookVariations.hookA_Curiosity}"`);
      console.log(`    Hook B (Shock):     "${opp.hookVariations.hookB_Shock}"`);
      console.log(`    Hook C (Value):     "${opp.hookVariations.hookC_DirectValue}"`);
    });

    console.log(`
------------------------------------------------------------
🛠️ GITHUB REPO HEALTH STATUS
------------------------------------------------------------
- Health: ${repoAudit.healthy ? '✓ ALL SYSTEMS HEALTHY' : '⚠️ ATTENTION NEEDED'}
${repoAudit.issuesFound.length > 0 ? repoAudit.issuesFound.map((i: string) => `  - Issue: ${i}`).join('\n') : '  - Zero compilation errors, clean git state.'}
`);

    console.log(`
============================================================
   ✅ Reelsmith Strategy Cycle Completed Successfully!
============================================================
`);
  }

  private saveMarkdownReport(audits: ChannelAudit[], opportunities: ContentOpportunity[], repoAudit: any): void {
    const reportPath = path.resolve('reports/reelsmith_latest_report.md');
    let md = `# 🚀 Reelsmith Intelligence & Growth Report
*Generated: ${new Date().toISOString()}*

---

## 1. Live Channel Performance

${audits
  .map(
    a => `### ${a.handle} (${a.channel})
- **Posts Sampled**: ${a.totalPostsSampled}
- **Total Likes**: ${a.totalLikes}
- **Total Comments**: ${a.totalComments}
- **Avg Engagement Rate**: ${a.avgEngagementRate.toFixed(1)}
- **Top Performing Post**: ${a.topPost ? `"${a.topPost.hookLine}" (${a.topPost.likeCount} likes)` : 'N/A'}
- **Strategic Recommendations**:
${a.strategicRecommendations.map(r => `  - ${r}`).join('\n')}
`
  )
  .join('\n\n')}

---

## 2. Scouted Viral Opportunities & A/B Hooks

${opportunities
  .map(
    (o, i) => `### ${i + 1}. ${o.topic} (${o.suggestedFormat} - Score: ${o.estimatedViralityScore}/100)
- **Target Channel**: \`${o.targetChannel}\`
- **Viral Trigger**: ${o.whyItCouldGoViral}
- **A/B Hook Experiments**:
  - **Hook A (Curiosity)**: "${o.hookVariations.hookA_Curiosity}"
  - **Hook B (Shock)**: "${o.hookVariations.hookB_Shock}"
  - **Hook C (Direct Value)**: "${o.hookVariations.hookC_DirectValue}"
`
  )
  .join('\n')}

---

## 3. DevOps & Repository Status
- **Status**: ${repoAudit.healthy ? 'HEALTHY' : 'ATTENTION REQUIRED'}
- **Issues Found**: ${repoAudit.issuesFound.length === 0 ? 'None' : repoAudit.issuesFound.join(', ')}

---

*Report generated by Reelsmith Autonomous AI Content Strategist.*
`;
    fs.writeFileSync(reportPath, md);
  }
}

// Direct Execution or Dashboard server
if (process.argv[1] && process.argv[1].includes('orchestrator')) {
  if (process.argv.includes('--dashboard') || process.argv.includes('-d')) {
    startDashboardServer();
  } else {
    const orchestrator = new ReelsmithOrchestrator();
    orchestrator.runFullStrategyCycle().catch(err => {
      console.error("Reelsmith Orchestrator error:", err);
      process.exit(1);
    });
  }
}
