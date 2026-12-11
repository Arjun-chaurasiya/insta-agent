/** Sends an HTML message to the owner chat. Never throws: a notification failure must not fail a job. */
export async function notify(html: string): Promise<void> {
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
