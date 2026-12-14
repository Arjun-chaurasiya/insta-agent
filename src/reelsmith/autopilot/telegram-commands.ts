import { escapeHtml } from '../bot/telegram-bot.js';
import { ChannelType } from '../types.js';
import { autopilot } from './autopilot-orchestrator.js';
import { AUTOPILOT } from './config.js';
import * as drafts from './drafts.js';

const SHORT: Record<string, string> = { TECH_MEME_CHANNEL: 'tech', STORY_CHANNEL: 'story', MYSTERY_CHANNEL: 'mystery' };

function trendLines(rows: any[]): string {
  if (!rows.length) return 'None yet.';
  return rows
    .map(r => `• <b>${Math.round(r.total)}</b> ${r.tier} · ${SHORT[r.channel as ChannelType]}${r.metrics_verified ? '' : ' · unverified'} · <a href="${escapeHtml(r.url)}">${escapeHtml(String(r.title || r.caption || r.url).replace(/\s+/g, ' ').slice(0, 70))}</a>`)
    .join('\n');
}

/**
 * Handles /autopilot_* and related commands. Returns the reply, or null if the text is not an autopilot command
 * (so the bot falls through to its existing handlers).
 */
export async function handleAutopilotCommand(text: string): Promise<string | null> {
  const [cmd, arg] = text.trim().split(/\s+/);
  const command = cmd.toLowerCase().replace(/@\w+$/, '');
  const known = ['/autopilot_status', '/trends', '/top_trends', '/production_queue', '/published_today', '/autopilot_pause',
    '/autopilot_resume', '/autopilot_dry_run', '/autopilot_live', '/autopilot_report', '/approve', '/reject'];
  if (!known.includes(command)) return null;
  if (!AUTOPILOT.databaseUrl) return '⚠️ Autopilot is not configured: set TREND_DATABASE_URL (and AUTOPILOT_ENABLED=true).';

  switch (command) {
    case '/autopilot_status': {
      const s = await autopilot.status();
      const t = s.today;
      return [
        '🤖 <b>Autopilot status</b>',
        `Mode: ${!s.enabled ? '⛔ disabled (AUTOPILOT_ENABLED=false)' : s.paused ? '⏸ paused' : '▶️ running'} · ${s.dryRun ? '🧪 dry run' : '🔴 live'}`,
        `Last discovery: ${s.lastDiscoveryAt || 'never'} · next: ${s.nextDiscoveryAt}`,
        `Last analysis: ${s.lastAnalysisAt || 'never'} · next: ${s.nextAnalysisAt}`,
        '',
        `Today: ${t.discovered} discovered · ${t.analyzed} analysed · ${t.selected} selected · ${t.generated} generated · ${t.published} published${t.simulated ? ` (+${t.simulated} dry-run)` : ''}`,
        `Failed jobs: ${t.failed_jobs} · queue: ${t.queued_jobs}`,
        `Spend: tech $${s.spendTodayUsd.TECH_MEME_CHANNEL}/$${s.budgetUsd.TECH_MEME_CHANNEL} · story $${s.spendTodayUsd.STORY_CHANNEL}/$${s.budgetUsd.STORY_CHANNEL}`,
      ].join('\n');
    }
    case '/trends':
      return `📈 <b>Latest qualified trends</b>\n${trendLines(await autopilot.trends({ limit: 10 }))}`;
    case '/top_trends':
      return `🏆 <b>Top opportunities (48h)</b>\n${trendLines(await autopilot.topTrends(10))}`;
    case '/production_queue': {
      const jobs = await autopilot.productionJobs(10);
      return `🎬 <b>Production jobs</b>\n${jobs.length ? jobs.map((j: any) => `• #${j.id} ${SHORT[j.channel]} <b>${j.status}</b> — ${escapeHtml(String(j.headline || j.concept).slice(0, 70))}${j.error ? `\n   ⚠️ ${escapeHtml(j.error.slice(0, 120))}` : ''}`).join('\n') : 'Empty.'}`;
    }
    case '/published_today': {
      const rows = await autopilot.published(24);
      return `🚀 <b>Published (24h)</b>\n${rows.length ? rows.map((p: any) => `• ${p.dry_run ? '🧪 ' : ''}${p.platform} ${SHORT[p.channel]}: ${escapeHtml(String(p.headline).slice(0, 70))}${p.url ? ` <a href="${escapeHtml(p.url)}">link</a>` : ''}`).join('\n') : 'Nothing yet.'}`;
    }
    case '/autopilot_pause':
      await autopilot.setPaused(true);
      return '⏸ Autopilot paused: no new analysis, production or publishing. Discovery keeps collecting. /autopilot_resume to continue.';
    case '/autopilot_resume':
      await autopilot.setEmergencyStop(false);
      await autopilot.setPaused(false);
      return '▶️ Autopilot resumed.';
    case '/autopilot_dry_run':
      await autopilot.setDryRun(true);
      return '🧪 Dry-run mode on: videos are produced but never posted.';
    case '/autopilot_live':
      await autopilot.setDryRun(false);
      return `🔴 Live publishing on. Limits: tech ${AUTOPILOT.maxDailyPosts.TECH_MEME_CHANNEL}/day, story ${AUTOPILOT.maxDailyPosts.STORY_CHANNEL}/day, ${AUTOPILOT.minPostIntervalMin} min apart. /autopilot_dry_run to stop.`;
    case '/autopilot_report':
      return autopilot.report(24);
    case '/approve':
    case '/reject': {
      if (!arg || !/^\d+$/.test(arg)) return `Usage: ${command} &lt;production job id&gt;`;
      try {
        await (command === '/approve' ? drafts.approve(arg, 'telegram') : drafts.reject(arg, 'telegram'));
        return `${command === '/approve' ? '✅ Approved' : '🗑 Rejected'} job #${arg}.`;
      } catch (err: any) {
        if (err instanceof drafts.DraftActionError) return `Job #${arg}: ${escapeHtml(err.message)}`;
        throw err;
      }
    }
  }
  return null;
}
