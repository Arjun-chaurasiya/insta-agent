import dotenv from 'dotenv';
import { MysteryProducer, MysteryProducerOptions } from '../mystery/mystery-producer.js';
import { MysteryCategory } from '../mystery/types.js';

dotenv.config();

async function main() {
  const args = process.argv.slice(2);
  const options: MysteryProducerOptions = {};

  for (const arg of args) {
    if (arg.startsWith('--topic=')) {
      options.topic = arg.split('=')[1].replace(/["']/g, '');
    } else if (arg.startsWith('--category=')) {
      options.category = arg.split('=')[1].toUpperCase().replace(/["']/g, '') as MysteryCategory;
    } else if (arg === '--publish' || arg === '--force-publish') {
      options.forcePublish = true;
    } else if (arg === '--preview' || arg === '--no-publish') {
      options.forcePublish = false;
      options.mode = 'APPROVAL';
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg.startsWith('--mode=')) {
      options.mode = arg.split('=')[1].toUpperCase().replace(/["']/g, '') as 'APPROVAL' | 'AUTOPILOT';
    }
  }

  // Publish live by default on autopilot unless explicitly requested otherwise
  if (options.forcePublish === undefined && !options.dryRun && options.mode !== 'APPROVAL') {
    options.forcePublish = true;
  }

  const producer = new MysteryProducer();
  const result = await producer.produceReel(options);

  console.log('\n============================================================');
  console.log(`   ✨ PRODUCTION SUMMARY`);
  console.log('============================================================');
  console.log('Topic:', result.topic.title);
  console.log('Category:', result.topic.category);
  console.log('Headline:', result.topic.headline);
  console.log('Cost:', `$${result.cost.totalCostUsd} USD`);
  console.log('Quality Gate Score:', `${result.quality?.overallScore}/100 (Passed: ${result.quality?.passed})`);
  console.log('Published Live:', result.published);
  console.log('Preview Pending:', result.previewPending);
  if (result.publicAssetUrl) console.log('CDN URL:', result.publicAssetUrl);
  if (result.instagramUrl) console.log('Instagram Live:', result.instagramUrl);
  if (result.facebookPostId) console.log('Facebook Video ID:', result.facebookPostId);
  for (const e of result.publishErrors || []) console.log('Publish error:', e);
  if (result.error) {
    // A requested publish that failed must not look like a green run
    console.error('[MysteryRunner]', result.error);
    process.exit(1);
  }
}

main().catch(err => {
  console.error('[MysteryRunner] Fatal error:', err);
  process.exit(1);
});
