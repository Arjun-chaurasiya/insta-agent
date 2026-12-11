import dotenv from 'dotenv';
import { ReelDeconstructor } from '../research/reel-deconstructor.js';
import { TrendSynthesizer } from '../engine/trend-synthesizer.js';
import { ChannelType } from '../types.js';

dotenv.config();

async function main() {
  const args = process.argv.slice(2);
  let url = '';
  let channel: ChannelType = 'TECH_MEME_CHANNEL';
  let notes = '';

  for (const arg of args) {
    if (arg.startsWith('--url=')) {
      url = arg.split('=')[1].replace(/["']/g, '');
    } else if (arg.startsWith('--channel=')) {
      const ch = arg.split('=')[1].toLowerCase();
      if (ch.includes('story') || ch.includes('kahani')) {
        channel = 'STORY_CHANNEL';
      } else {
        channel = 'TECH_MEME_CHANNEL';
      }
    } else if (arg.startsWith('--notes=')) {
      notes = arg.split('=')[1].replace(/["']/g, '');
    }
  }

  if (!url) {
    console.error('Usage: npm run reelsmith:clone -- --url="<reel_url>" [--channel="tech|story"] [--notes="..."]');
    process.exit(1);
  }

  console.log('========================================================');
  console.log('      🧬 REELSMITH REEL DECONSTRUCTOR & CLONER');
  console.log('========================================================');
  console.log('Target Reel:', url);
  console.log('Target Channel:', channel);
  if (notes) console.log('Custom Notes:', notes);

  // 1. Deconstruct
  const deconstructor = new ReelDeconstructor();
  const deconstruction = await deconstructor.deconstructVideo(url);

  console.log('\n--- DECONSTRUCTION SUMMARY ---');
  console.log('Hook:', deconstruction.hook.hookCategory, `(${deconstruction.hook.predictedRetentionScore}/100)`);
  console.log('Why it works:', deconstruction.hook.whyItStopsTheScroll);
  console.log('Pacing:', `${deconstruction.pacing.sceneCutFrequencySec}s cut rate | ${deconstruction.pacing.speakingRateWPM} WPM`);

  // 2. Synthesize & Produce
  const synthesizer = new TrendSynthesizer();
  const result = await synthesizer.produceAndSyndicateClone(deconstruction, channel, notes);

  console.log('\n========================================================');
  console.log('      🎉 CLONED REEL SUCCESSFULLY SYNDICATED!');
  console.log('========================================================');
  console.log('Headline:', result.headline);
  console.log('Public CDN Asset:', result.publicAssetUrl);
  if (result.instagramLiveUrl) console.log('Live Instagram:', result.instagramLiveUrl);
  if (result.facebookVideoId) console.log('Facebook Video ID:', result.facebookVideoId);
  if (result.youtubeShortUrl) console.log('YouTube Short:', result.youtubeShortUrl);
  console.log('Report saved to:', result.runReportPath);
}

main().catch((err) => {
  console.error('Fatal clone runner error:', err);
  process.exit(1);
});
