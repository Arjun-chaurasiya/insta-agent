import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import axios from 'axios';
import dotenv from 'dotenv';
import { FacebookPagePublisher } from './facebook-publisher.js';

dotenv.config();

export interface CustomPublishOptions {
  videoPath: string;
  title?: string;
  caption?: string;
  hashtags?: string;
  publishToOfficeSeGharTak?: boolean;
  publishToKahaniKiDuniya?: boolean;
}

export interface PublishResult {
  channel: string;
  instagramPostId?: string;
  instagramPermalink?: string;
  facebookVideoId?: string;
  error?: string;
}

export class CustomVideoPublisher {
  /**
   * Hosts a local video file on GitHub Releases to obtain a public direct download URL
   * that Meta Graph API can fetch.
   */
  public static async hostAssetOnGitHub(filePath: string, title: string): Promise<string> {
    console.log(`[Asset Host] Preparing to host video asset on GitHub Releases...`);
    const cleanFileName = 'bridge_pillar_construction.mp4';
    const tmpCopyPath = path.join('/tmp', cleanFileName);

    if (filePath !== tmpCopyPath) {
      fs.copyFileSync(filePath, tmpCopyPath);
    }

    const tag = `reel-${Date.now()}`;
    const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';
    const safeTitle = title.replace(/"/g, '').slice(0, 60);

    const cmd = `gh release create "${tag}" "${tmpCopyPath}" --title "${safeTitle}" --notes "Automated reel content asset" -R "${repo}"`;
    console.log(`[Asset Host] Executing: ${cmd}`);
    execSync(cmd, { stdio: 'inherit' });

    const publicUrl = `https://github.com/${repo}/releases/download/${tag}/${cleanFileName}`;
    console.log(`[Asset Host] ✓ Public URL ready: ${publicUrl}`);
    return publicUrl;
  }

  /**
   * Generates a viral Hindi caption and SEO hashtags using Gemini API.
   */
  public static async generateViralCaption(topic: string): Promise<{ title: string; caption: string; hashtags: string }> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return this.getDefaultCaption();
    }

    const prompt = `Act as an expert Instagram Reel and Facebook Video viral strategist.
Generate an irresistible, viral Hindi/Hinglish caption and hashtags for an educational/engineering reel titled:
"${topic}"

The caption must include:
1. High-retention Hook line with emojis
2. Quick fascinating summary explaining how civil engineers build pillars in 50-foot flowing deep river water (Cofferdam / कॉफरडैम तकनीक, स्टील की दीवारें ठोकना, मोटर से पानी बाहर निकालना, सूखी जमीन पर गहरी खुदाई और पिलर की मजबूत नींव) in clean, engaging Hindi
3. Engaging audience question to drive comments (e.g. "क्या आपको सिविल इंजीनियरिंग का यह चमत्कार पहले पता था?")
4. Call to action to follow and share
5. High-reach SEO hashtags (15-20 trending hashtags)

Return clean JSON:
{
  "title": "Short catchy title (under 60 chars)",
  "caption": "Full body text of the caption with emojis and formatted paragraphs",
  "hashtags": "#hashtag1 #hashtag2 ..."
}`;

    const candidateModels = ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash'];
    for (const model of candidateModels) {
      try {
        console.log(`[AI Caption] Requesting viral caption via ${model}...`);
        const res = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
          {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          },
          { timeout: 30000 }
        );

        const raw = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.title && parsed.caption && parsed.hashtags) {
            console.log(`[AI Caption] ✓ Generated viral caption successfully!`);
            return parsed;
          }
        }
      } catch (err: any) {
        console.warn(`[AI Caption] Model ${model} notice:`, err.response?.data?.error?.message || err.message);
      }
    }

    console.log(`[AI Caption] Using pre-crafted high-converting viral caption.`);
    return this.getDefaultCaption();
  }

  public static getDefaultCaption(): { title: string; caption: string; hashtags: string } {
    return {
      title: '50 फुट बहते पानी के बीच ब्रिज का पिलर कैसे बनता है?',
      caption: `50 फुट गहरी बहती नदी में आखिर कैसे खड़ा होता है ब्रिज का इतना बड़ा पिलर? 😱🌉🌊

जरा सोचिए, जहाँ पानी का बहाव इतना तेज हो, वहाँ कोई कैसे नींव रख सकता है? सिविल इंजीनियर्स इसके लिए एक गज़ब की तकनीक का इस्तेमाल करते हैं जिसे 'कॉफरडैम' (Cofferdam) कहते हैं। 🏗️

सबसे पहले नदी के बीचों-बीच भारी-भरकम स्टील की दीवारों (Sheet Piles) को जमीन के अंदर ठोककर पानी के आने का रास्ता बंद किया जाता है। इसके बाद बड़े-बड़े पंप और मोटरों की मदद से उस घेरे के अंदर का सारा पानी बाहर निकाल दिया जाता है। ⚙️

जब वह जगह पूरी तरह सूखी जमीन बन जाती है, तब शुरू होती है असली इंजीनियरिंग—गहरी खुदाई और कंक्रीट से पिलर की मजबूत नींव तैयार करने का काम। प्रकृति के बहाव को रोककर इंसानी दिमाग का ऐसा चमत्कार देखकर सच में रोंगटे खड़े हो जाते हैं! 🤯

क्या आपको सिविल इंजीनियरिंग का यह नायाब तरीका पहले से पता था? हमें कमेंट्स में जरूर बताएं! 👇

ऐसी ही हैरान कर देने वाली इंजीनियरिंग वीडियोज़ के लिए हमें अभी फॉलो करें और इस वीडियो को अपने दोस्तों के साथ शेयर करना न भूलें! 🤝📲`,
      hashtags:
        '#CivilEngineering #Megastructures #BridgeConstruction #EngineeringWonders #IncredibleIndia #ScienceFacts #TechGyan #ConstructionLife #CivilEngineers #DeepRiverBridge #Cofferdam #EngineeringMarvels #ViralReels #HindiTech #LearningEveryday #ExplorePage',
    };
  }

  /**
   * Publishes an Instagram Reel container and polls until processing finishes.
   */
  public static async publishInstagramReel(
    igUserId: string,
    accessToken: string,
    videoUrl: string,
    caption: string,
    label: string
  ): Promise<{ postId: string; permalink: string }> {
    console.log(`\n[Instagram - ${label}] Creating Reel container...`);
    const containerRes = await axios.post(`https://graph.facebook.com/v22.0/${igUserId}/media`, {
      media_type: 'REELS',
      video_url: videoUrl,
      caption: caption,
      share_to_feed: true,
      access_token: accessToken,
    });

    const creationId = containerRes.data?.id;
    if (!creationId) {
      throw new Error(`Failed to create Instagram Reel container for ${label}`);
    }
    console.log(`[Instagram - ${label}] Container ID: ${creationId}. Polling Meta status...`);

    let isReady = false;
    let attempts = 0;
    while (!isReady && attempts < 40) {
      attempts++;
      await new Promise((r) => setTimeout(r, 5000));
      const statusRes = await axios.get(`https://graph.facebook.com/v22.0/${creationId}`, {
        params: { fields: 'status_code,status', access_token: accessToken },
      });
      const st = statusRes.data?.status_code;
      console.log(`[Instagram - ${label}] Processing status (attempt ${attempts}/40): ${st}`);
      if (st === 'FINISHED') {
        isReady = true;
      } else if (st === 'ERROR') {
        throw new Error(`Instagram Reel processing failed on Meta for ${label}: ${JSON.stringify(statusRes.data)}`);
      }
    }

    if (!isReady) {
      throw new Error(`Timeout waiting for Instagram Reel container ${creationId} to finish processing.`);
    }

    console.log(`[Instagram - ${label}] Publishing Reel container ${creationId}...`);
    const pubRes = await axios.post(`https://graph.facebook.com/v22.0/${igUserId}/media_publish`, {
      creation_id: creationId,
      access_token: accessToken,
    });

    const postId = pubRes.data?.id;
    console.log(`[Instagram - ${label}] ✓ Successfully published Reel! Post ID: ${postId}`);

    let permalink = '';
    try {
      const pRes = await axios.get(`https://graph.facebook.com/v22.0/${postId}`, {
        params: { fields: 'permalink', access_token: accessToken },
      });
      permalink = pRes.data?.permalink || '';
      if (permalink) {
        console.log(`[Instagram - ${label}] Live Reel URL: ${permalink}`);
      }
    } catch (err: any) {
      console.warn(`[Instagram - ${label}] Could not fetch permalink:`, err.message);
    }

    return { postId, permalink };
  }

  /**
   * Main syndication workflow: hosts video on GitHub, then posts to selected channels.
   */
  public static async syndicateVideo(options: CustomPublishOptions): Promise<PublishResult[]> {
    const results: PublishResult[] = [];

    // 1. Generate or prepare caption
    let title = options.title;
    let caption = options.caption;
    let hashtags = options.hashtags;

    if (!caption || !hashtags) {
      const generated = await this.generateViralCaption(
        options.title || 'गहरी नदी के ५० फुट बहते पानी के बीच Bridge का विशाल पिलर कैसे बनाया जाता है 😱🌉🌊'
      );
      title = title || generated.title;
      caption = caption || generated.caption;
      hashtags = hashtags || generated.hashtags;
    }

    const fullCaption = `${caption}\n\n.\n.\n${hashtags}`;

    // 2. Host video on GitHub Releases
    const publicUrl = await this.hostAssetOnGitHub(options.videoPath, title!);

    // 3. Channel 1: OfficeSeGharTak (@officeseghartak97 + Facebook Page Officeseghartak)
    if (options.publishToOfficeSeGharTak !== false) {
      const igUserId = process.env.IG_USER_ID;
      const igToken = process.env.IG_ACCESS_TOKEN;
      const fbPageId = process.env.FB_PAGE_ID;

      const res: PublishResult = { channel: 'OfficeSeGharTak' };

      if (igUserId && igToken) {
        try {
          const igRes = await this.publishInstagramReel(
            igUserId,
            igToken,
            publicUrl,
            fullCaption,
            '@officeseghartak97'
          );
          res.instagramPostId = igRes.postId;
          res.instagramPermalink = igRes.permalink;
        } catch (err: any) {
          console.error(`[OfficeSeGharTak] Instagram error:`, err.response?.data?.error?.message || err.message);
          res.error = err.message;
        }
      }

      if (fbPageId && igToken) {
        try {
          const fbVideoId = await FacebookPagePublisher.publishVideo(
            fbPageId,
            igToken,
            publicUrl,
            title!,
            fullCaption
          );
          if (fbVideoId) {
            res.facebookVideoId = fbVideoId;
          }
        } catch (err: any) {
          console.error(`[OfficeSeGharTak] Facebook Page error:`, err.message);
        }
      }

      results.push(res);
    }

    // 4. Channel 2: Kahani Ki Duniya (@kahanikiduniya58 + Facebook Page Kahani Ki Duniya)
    if (options.publishToKahaniKiDuniya !== false) {
      const kahaniIgUserId = process.env.KAHANI_IG_USER_ID;
      const kahaniToken = process.env.KAHANI_ACCESS_TOKEN;
      const kahaniFbPageId = process.env.KAHANI_FB_PAGE_ID;

      const res: PublishResult = { channel: 'Kahani Ki Duniya' };

      if (kahaniIgUserId && kahaniToken) {
        try {
          const igRes = await this.publishInstagramReel(
            kahaniIgUserId,
            kahaniToken,
            publicUrl,
            fullCaption,
            '@kahanikiduniya58'
          );
          res.instagramPostId = igRes.postId;
          res.instagramPermalink = igRes.permalink;
        } catch (err: any) {
          console.error(`[Kahani Ki Duniya] Instagram error:`, err.response?.data?.error?.message || err.message);
          res.error = err.message;
        }
      }

      if (kahaniFbPageId && kahaniToken) {
        try {
          const fbVideoId = await FacebookPagePublisher.publishVideo(
            kahaniFbPageId,
            kahaniToken,
            publicUrl,
            title!,
            fullCaption
          );
          if (fbVideoId) {
            res.facebookVideoId = fbVideoId;
          }
        } catch (err: any) {
          console.error(`[Kahani Ki Duniya] Facebook Page error:`, err.message);
        }
      }

      results.push(res);
    }

    return results;
  }
}
