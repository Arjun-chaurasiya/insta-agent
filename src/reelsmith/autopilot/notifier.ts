import { query } from '../trends/trend-database.js';

export type ActivityCategory = 'discovery' | 'analysis' | 'production' | 'publishing' | 'learning' | 'system' | 'audit';

export interface ActivityOptions {
  level?: 'info' | 'success' | 'warning' | 'error';
  actor?: string;
  refType?: 'trend' | 'job' | 'published';
  refId?: string;
}

/** Persists an event for the dashboard activity feed. Never throws: logging must not fail a job. */
export async function logActivity(category: ActivityCategory, message: string, opts: ActivityOptions = {}): Promise<void> {
  try {
    await query(
      `INSERT INTO activity_events (category, level, message, actor, ref_type, ref_id) VALUES ($1, $2, $3, $4, $5, $6)`,
      [category, opts.level || 'info', message.slice(0, 2000), opts.actor || null, opts.refType || null, opts.refId || null]
    );
  } catch (err: any) {
    console.warn('[Autopilot] Activity log failed:', err.message);
  }
}

/**
 * Records the event in the activity feed and sends it to the owner's Telegram chat.
 * Never throws: a notification failure must not fail a job.
 */
export async function notify(html: string, category: ActivityCategory, opts: ActivityOptions = {}): Promise<void> {
  await logActivity(category, html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'), opts);
  try {
    // Lazy import: the bot module imports the autopilot, so a static import would be circular
    const { TelegramViralBot } = await import('../bot/telegram-bot.js');
    const bot = new TelegramViralBot();
    if (!bot.isConfigured()) return;
    await bot.sendMessage(process.env.TELEGRAM_CHAT_ID || '813927849', html); // same owner default as telegram-report
  } catch (err: any) {
    console.warn('[Autopilot] Telegram notification failed:', err.message);
  }
}
