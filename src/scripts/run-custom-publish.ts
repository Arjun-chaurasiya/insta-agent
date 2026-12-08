import { CustomVideoPublisher } from '../viralx/syndication/custom-video-publisher.js';

async function main() {
  const videoPath = '/tmp/bridge_pillar_construction.mp4';
  console.log('Starting custom reel syndication for:', videoPath);

  const results = await CustomVideoPublisher.syndicateVideo({
    videoPath,
    publishToOfficeSeGharTak: true,
    publishToKahaniKiDuniya: true,
  });

  console.log('\n================ SYNDICATION RESULTS ================');
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error('Syndication script failed:', err);
  process.exit(1);
});
