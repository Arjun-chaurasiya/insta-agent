import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';
import { MysteryCategory, CalendarDayPlan, MysteryTopic } from './types.js';

export const WEEKLY_SCHEDULE: { dayIndex: number; dayName: string; category: MysteryCategory; label: string; example: string }[] = [
  { dayIndex: 0, dayName: 'Sunday', category: 'DARK_FACTS', label: '🌑 Dark & Shocking Facts', example: 'दुनिया के 5 ऐसे तथ्य जिन पर यकीन करना मुश्किल है!' },
  { dayIndex: 1, dayName: 'Monday', category: 'SPACE', label: '🌌 Space Mysteries', example: 'क्या ब्लैक होल इंसान को जिंदा निगल सकता है?' },
  { dayIndex: 2, dayName: 'Tuesday', category: 'HISTORICAL', label: '🏛️ Historical Mysteries', example: 'दुनिया की वह सभ्यता जो अचानक गायब हो गई!' },
  { dayIndex: 3, dayName: 'Wednesday', category: 'SCIENCE_PSYCHOLOGY', label: '🧠 Science & Psychology', example: 'आपका दिमाग आपको हर दिन कैसे धोखा देता है?' },
  { dayIndex: 4, dayName: 'Thursday', category: 'OCEAN', label: '🌊 Ocean Mysteries', example: 'समुद्र की गहराई में आखिर क्या छिपा है?' },
  { dayIndex: 5, dayName: 'Friday', category: 'UNSOLVED', label: '🧩 Unsolved Mysteries', example: 'इस रहस्य का जवाब आज तक कोई नहीं दे पाया!' },
  { dayIndex: 6, dayName: 'Saturday', category: 'SPACE', label: '🌌 Space & Universe', example: 'क्या हमारी धरती के अलावा भी जीवन है?' },
];

export class MysteryCalendar {
  private calendarReportPath: string;

  constructor() {
    this.calendarReportPath = CONFIG.paths.mysteryCalendarFile;
  }

  /**
   * Returns the designated category for a given date based on the 7-day content strategy.
   */
  public getCategoryForDate(date: Date = new Date()): MysteryCategory {
    const day = date.getDay(); // 0 is Sunday
    const entry = WEEKLY_SCHEDULE.find(s => s.dayIndex === day);
    return entry ? entry.category : 'SPACE';
  }

  /**
   * Returns the display label for a category.
   */
  public getCategoryLabel(category: MysteryCategory): string {
    const found = WEEKLY_SCHEDULE.find(s => s.category === category);
    return found ? found.label : category;
  }

  /**
   * Generates a 7-day upcoming production schedule starting from today.
   */
  public generateSevenDayPlan(plannedTopics: MysteryTopic[] = []): CalendarDayPlan[] {
    const plans: CalendarDayPlan[] = [];
    const today = new Date();

    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const dayIndex = d.getDay();
      const sched = WEEKLY_SCHEDULE.find(s => s.dayIndex === dayIndex) || WEEKLY_SCHEDULE[1];
      const dateStr = d.toISOString().slice(0, 10);

      // Find if a topic is already assigned for this date/category
      const assigned = plannedTopics.find(p => p.scheduledDate === dateStr || p.category === sched.category);

      plans.push({
        dayOfWeek: sched.dayName,
        dateStr,
        category: sched.category,
        categoryLabel: sched.label,
        exampleTheme: sched.example,
        assignedTopic: assigned,
      });
    }

    this.exportCalendarReport(plans);
    return plans;
  }

  /**
   * Exports the upcoming 7-day production calendar into reports/MYSTERY_CONTENT_CALENDAR.md.
   */
  public exportCalendarReport(plans: CalendarDayPlan[]): void {
    const dir = path.dirname(this.calendarReportPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const md = `# 📅 MysteryVerse Hindi: 7-Day Autonomous Content Calendar
*Last Updated: ${new Date().toLocaleString()}*

---

## 🎯 Weekly Content Schedule & Category Rotation
| Day | Date | Category | Target Theme / Topic | Status |
| :--- | :--- | :--- | :--- | :---: |
${plans.map(p => {
  const topicTitle = p.assignedTopic ? `**${p.assignedTopic.title}**` : `*Dynamic Rotation: ${p.exampleTheme}*`;
  const status = p.assignedTopic ? `\`${p.assignedTopic.status}\`` : '`RESEARCH_QUEUED`';
  return `| **${p.dayOfWeek}** | \`${p.dateStr}\` | ${p.categoryLabel} | ${topicTitle} | ${status} |`;
}).join('\n')}

---

## ⏰ Optimal Publishing Windows (Asia/Kolkata IST)
- **Instagram Reels:** \`07:30 PM IST\` (14:00 UTC) - Primary Evening Commute / Prime-time
- **YouTube Shorts:** \`08:00 PM IST\` (14:30 UTC)
- **Facebook Reels:** \`08:15 PM IST\` (14:45 UTC)
- **Scale Slot (After 30 days):** \`12:30 PM IST\` (07:00 UTC)

---
*Managed autonomously by Reelsmith MysteryVerse Content Calendar Engine.*
`;
    fs.writeFileSync(this.calendarReportPath, md, 'utf-8');
  }
}
