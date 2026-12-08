import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import axios from 'axios';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { createCanvas, SKRSContext2D } from '@napi-rs/canvas';
import { CONFIG } from '../config.js';
import { ReelDeconstruction } from '../research/reel-deconstructor.js';
import { ChannelType } from '../types.js';
import { FacebookPagePublisher } from '../syndication/facebook-publisher.js';
import { YouTubeShortsPublisher } from '../syndication/youtube-publisher.js';
import { MonetizationTracker } from '../growth/monetization-tracker.js';

export interface SynthesizedReelPlan {
  headline: string;
  targetChannel: ChannelType;
  voiceoverScript: string;
  scenes: {
    badge: string;
    title: string;
    description: string;
    visualPrompt: string;
  }[];
  caption: string;
  hashtags: string;
  engagementQuestion: string;
}

export interface ClonedVideoResult {
  headline: string;
  channel: ChannelType;
  videoPath: string;
  publicAssetUrl: string;
  instagramLiveUrl?: string;
  facebookVideoId?: string;
  youtubeShortUrl?: string;
  runReportPath: string;
}

export class TrendSynthesizer {
  private apiKey: string;
  private model: string;

  constructor() {
    this.apiKey = CONFIG.gemini.apiKey || process.env.GEMINI_API_KEY || '';
    this.model = CONFIG.gemini.model || process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
  }

  /**
   * Translates a reverse-engineered viral deconstruction into an original, high-performing video plan.
   */
  public async formulateClonedPlan(
    deconstruction: ReelDeconstruction,
    channel: ChannelType,
    customTopicNotes?: string
  ): Promise<SynthesizedReelPlan> {
    console.log(`[Trend Synthesizer] Formulating original viral clone for ${channel}...`);

    const adaptation = channel === 'TECH_MEME_CHANNEL'
      ? deconstruction.adaptations.tech
      : deconstruction.adaptations.story;

    const topicNoteText = customTopicNotes ? `\nUser's Custom Direction/Topic: "${customTopicNotes}"` : '';

    const prompt = `You are the Executive Viral Director for ${channel === 'TECH_MEME_CHANNEL' ? '@officeseghartak97 (Tech & Megastructures)' : '@kahanikiduniya58 (Hindi Sacred Stories & Ramayana)'}.
We just reverse-engineered a viral short-form video that has an algorithmic retention score of ${deconstruction.hook.predictedRetentionScore}/100.

VIRAL BLUEPRINT TO MIRROR:
- Hook Type: ${deconstruction.hook.hookCategory}
- Opening Pattern Interrupt: ${deconstruction.hook.patternInterruptType}
- Narrative Arc: Hook (${deconstruction.pacing.narrativeArc.hook}) -> Tension (${deconstruction.pacing.narrativeArc.risingAction}) -> Climax (${deconstruction.pacing.narrativeArc.turningPoint}) -> Payoff (${deconstruction.pacing.narrativeArc.resolutionOrPayoff})
- Recommended Angle: ${adaptation.conceptHeadline}
- Hook Formula: ${adaptation.hookFormulaToReplicate}
${topicNoteText}

TASK:
Craft a 100% ORIGINAL, BRAND NEW viral short-form reel script for our channel that replicates this exact pacing and retention rhythm.
${channel === 'TECH_MEME_CHANNEL' ? 'Language: Engaging Hindi / Hinglish. Clear, fascinating, fast-paced (30-40 seconds).' : 'Language: Pure, inspiring, emotional Hindi (शुद्ध हिंदी). Satisfying story arc with moral (35-45 seconds).'}

Return STRICT JSON:
{
  "headline": "Catchy short headline with emojis (under 60 chars)",
  "voiceoverScript": "Complete spoken Hindi narration script ready for TTS",
  "scenes": [
    {
      "badge": "✨ शुरुआती मोड़",
      "title": "Scene 1 Headline",
      "description": "Short takeaway line for subtitles",
      "visualPrompt": "Detailed visual description for scene 1"
    },
    {
      "badge": "⚡ बड़ी चुनौती",
      "title": "Scene 2 Headline",
      "description": "Short takeaway line for subtitles",
      "visualPrompt": "Detailed visual description for scene 2"
    },
    {
      "badge": "🔥 रोमांचक मोड़",
      "title": "Scene 3 Headline",
      "description": "Short takeaway line for subtitles",
      "visualPrompt": "Detailed visual description for scene 3"
    },
    {
      "badge": "🌟 समाधान व सीख",
      "title": "Scene 4 Headline",
      "description": "Short takeaway line for subtitles",
      "visualPrompt": "Detailed visual description for scene 4"
    }
  ],
  "caption": "Full body text for Instagram & Facebook caption",
  "hashtags": "#hashtag1 #hashtag2 ...",
  "engagementQuestion": "A provocative question to ask the audience in the comments"
}`;

    let parsedPlan: any = null;
    try {
      const res = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        },
        { timeout: 45000 }
      );

      const raw = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (raw) {
        parsedPlan = JSON.parse(raw);
      }
    } catch (err: any) {
      console.warn(`[Trend Synthesizer] AI plan generation error:`, err.message);
    }

    if (!parsedPlan || !parsedPlan.headline) {
      console.log(`[Trend Synthesizer] Using structured fallback synthesis`);
      parsedPlan = this.buildFallbackPlan(adaptation, channel);
    }

    return {
      headline: parsedPlan.headline,
      targetChannel: channel,
      voiceoverScript: parsedPlan.voiceoverScript,
      scenes: parsedPlan.scenes,
      caption: parsedPlan.caption,
      hashtags: parsedPlan.hashtags,
      engagementQuestion: parsedPlan.engagementQuestion,
    };
  }

  /**
   * Generates edge TTS narration audio file.
   */
  public async generateVoiceover(script: string, channel: ChannelType, outputPath: string): Promise<string> {
    const voice = channel === 'TECH_MEME_CHANNEL'
      ? (process.env.VOICE_NAME || 'hi-IN-MadhurNeural')
      : (process.env.HINDI_VOICE || 'hi-IN-SwaraNeural');

    console.log(`[Audio Engine] Synthesizing high-retention narration using ${voice}...`);
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const outDir = path.dirname(outputPath);
    fs.mkdirSync(outDir, { recursive: true });
    const res = await tts.toFile(outDir, script);
    if (res?.audioFilePath && res.audioFilePath !== outputPath) {
      if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
      fs.renameSync(res.audioFilePath, outputPath);
    }

    console.log(`[Audio Engine] ✓ Narration audio ready: ${outputPath}`);
    return outputPath;
  }

  /**
   * Renders 4 high-contrast, modern vertical canvas cards for Ken Burns video assembly.
   */
  public renderSceneCards(plan: SynthesizedReelPlan, outputDir: string): string[] {
    fs.mkdirSync(outputDir, { recursive: true });
    const paths: string[] = [];

    const isTech = plan.targetChannel === 'TECH_MEME_CHANNEL';
    const bgGradientColors = isTech
      ? [
          ['#0F172A', '#1E293B'],
          ['#0B132B', '#1C2541'],
          ['#111827', '#1F2937'],
          ['#030712', '#111827'],
        ]
      : [
          ['#2E1065', '#4C1D95'],
          ['#451A03', '#78350F'],
          ['#1E1B4B', '#312E81'],
          ['#064E3B', '#065F46'],
        ];

    const accentColor = isTech ? '#38BDF8' : '#F59E0B';

    plan.scenes.forEach((sc, idx) => {
      const cardPath = path.join(outputDir, `scene-card-${idx + 1}.png`);
      const canvas = createCanvas(1080, 1920);
      const ctx = canvas.getContext('2d');

      // 1. Background Gradient
      const grad = ctx.createLinearGradient(0, 0, 1080, 1920);
      const colors = bgGradientColors[idx % bgGradientColors.length];
      grad.addColorStop(0, colors[0]);
      grad.addColorStop(1, colors[1]);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1080, 1920);

      // 2. Subtle Glow Circle
      const glow = ctx.createRadialGradient(540, 700, 50, 540, 700, 600);
      glow.addColorStop(0, `${accentColor}33`);
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 1080, 1920);

      // 3. Category / Scene Badge
      ctx.fillStyle = `${accentColor}22`;
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(140, 260, 800, 80, 40);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accentColor;
      ctx.font = 'bold 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sc.badge.toUpperCase(), 540, 314);

      // 4. Main Headline
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 64px sans-serif';
      ctx.textAlign = 'center';
      this.drawWrappedText(ctx, sc.title, 540, 540, 860, 80);

      // 5. Card Container for description
      ctx.fillStyle = '#00000088';
      ctx.beginPath();
      ctx.roundRect(120, 880, 840, 460, 32);
      ctx.fill();

      ctx.fillStyle = '#E2E8F0';
      ctx.font = '500 44px sans-serif';
      this.drawWrappedText(ctx, sc.description, 540, 980, 760, 64);

      // 6. Channel Watermark & Footer
      ctx.fillStyle = '#94A3B8';
      ctx.font = 'bold 34px sans-serif';
      const handle = isTech ? '@officeseghartak97' : '@kahanikiduniya58';
      ctx.fillText(`Follow ${handle} for Daily Viral Stories`, 540, 1680);

      fs.writeFileSync(cardPath, canvas.toBuffer('image/png'));
      paths.push(cardPath);
    });

    console.log(`[Canvas Studio] ✓ Rendered ${paths.length} scene cards for Ken Burns composition.`);
    return paths;
  }

  private drawWrappedText(ctx: SKRSContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
    const words = text.split(' ');
    let line = '';
    let currentY = y;

    for (let i = 0; i < words.length; i++) {
      const testLine = line + words[i] + ' ';
      const metrics = ctx.measureText(testLine);
      if (metrics.width > maxWidth && i > 0) {
        ctx.fillText(line, x, currentY);
        line = words[i] + ' ';
        currentY += lineHeight;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, x, currentY);
  }

  /**
   * Assembles animated 9:16 vertical video using Ken Burns pan & zoom with FFmpeg.
   */
  public async assembleVideo(sceneCardPaths: string[], audioPath: string, outputPath: string): Promise<string> {
    console.log(`[Video Composer] Composing animated 1080x1920 video with FFmpeg...`);
    const tmpDir = path.dirname(outputPath);

    // Measure audio duration
    let totalDur = 30.0;
    try {
      const probeOut = execSync(`ffprobe -i "${audioPath}" -show_entries format=duration -v quiet -of csv="p=0"`, { encoding: 'utf-8' });
      const val = parseFloat(probeOut.trim());
      if (!isNaN(val) && val > 0) totalDur = val;
    } catch {}

    const sceneDur = totalDur / sceneCardPaths.length;
    const fps = 30;
    const framesPerScene = Math.ceil(sceneDur * fps);

    const clipPaths: string[] = [];
    const motions = [
      `zoompan=z='min(zoom+0.0012,1.2)':d=${framesPerScene}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps}`,
      `zoompan=z='max(1.18-0.0012*on,1.0)':d=${framesPerScene}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps}`,
      `zoompan=z='min(zoom+0.001,1.15)':d=${framesPerScene}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps}`,
      `zoompan=z='max(1.15-0.001*on,1.0)':d=${framesPerScene}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps}`,
    ];

    sceneCardPaths.forEach((imgPath, idx) => {
      const clipPath = path.join(tmpDir, `clone-clip-${idx}-${Date.now()}.mp4`);
      const motion = motions[idx % motions.length];
      const cmd = `ffmpeg -y -loop 1 -i "${imgPath}" -vf "${motion}" -c:v libx264 -t ${sceneDur} -pix_fmt yuv420p "${clipPath}"`;
      execSync(cmd, { stdio: 'pipe' });
      clipPaths.push(clipPath);
    });

    const concatTxt = path.join(tmpDir, `clone-concat-${Date.now()}.txt`);
    fs.writeFileSync(concatTxt, clipPaths.map(p => `file '${p}'`).join('\n'));

    // Merge video clips with audio voiceover
    const mergeCmd = `ffmpeg -y -f concat -safe 0 -i "${concatTxt}" -i "${audioPath}" -c:v libx264 -preset slow -crf 20 -c:a aac -b:a 192k -shortest "${outputPath}"`;
    execSync(mergeCmd, { stdio: 'pipe' });

    // Clean up temporary scene clips
    clipPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));
    if (fs.existsSync(concatTxt)) fs.unlinkSync(concatTxt);

    console.log(`[Video Composer] ✓ Video assembly complete: ${outputPath}`);
    return outputPath;
  }

  /**
   * Hosts asset on GitHub Releases to produce direct CDN URL.
   */
  public async hostAssetOnGitHub(videoPath: string, title: string): Promise<string> {
    const repo = process.env.GITHUB_REPOSITORY || 'Arjun-chaurasiya/insta-agent';
    const tag = `clone-${Date.now()}`;
    const cleanTitle = title.replace(/"/g, '').slice(0, 50);

    console.log(`[CDN Host] Uploading cloned video to GitHub Releases (${tag})...`);
    const cmd = `gh release create "${tag}" "${videoPath}" --title "${cleanTitle}" --notes "ViralX Cloned Reel Asset" -R "${repo}"`;
    execSync(cmd, { stdio: 'inherit' });

    const fileName = path.basename(videoPath);
    const publicUrl = `https://github.com/${repo}/releases/download/${tag}/${fileName}`;
    console.log(`[CDN Host] ✓ Direct CDN URL ready: ${publicUrl}`);
    return publicUrl;
  }

  /**
   * End-to-End Orchestrator: Formulates, Renders, and Publishes a cloned reel.
   */
  public async produceAndSyndicateClone(
    deconstruction: ReelDeconstruction,
    channel: ChannelType,
    customTopicNotes?: string
  ): Promise<ClonedVideoResult> {
    const workDir = path.resolve('data/clones/workspace');
    fs.mkdirSync(workDir, { recursive: true });

    const timestamp = Date.now();
    const audioPath = path.join(workDir, `clone-${timestamp}-audio.mp3`);
    const videoPath = path.join(workDir, `clone-${timestamp}-reel.mp4`);

    // 1. Formulate Plan
    const plan = await this.formulateClonedPlan(deconstruction, channel, customTopicNotes);

    // 2. Generate Voiceover Audio
    await this.generateVoiceover(plan.voiceoverScript, channel, audioPath);

    // 3. Render Visual Scene Cards
    const sceneCardPaths = this.renderSceneCards(plan, workDir);

    // 4. Assemble Video
    await this.assembleVideo(sceneCardPaths, audioPath, videoPath);

    // 5. Host on CDN
    const publicAssetUrl = await this.hostAssetOnGitHub(videoPath, plan.headline);

    // 6. Cross-Post to Social Media
    const isTech = channel === 'TECH_MEME_CHANNEL';
    const igUserId = isTech ? (process.env.IG_USER_ID || '17841446389821054') : (process.env.KAHANI_IG_USER_ID || '17841414057516503');
    const accessToken = isTech ? process.env.IG_ACCESS_TOKEN : process.env.KAHANI_ACCESS_TOKEN;
    const fbPageId = isTech ? (process.env.FB_PAGE_ID || '1412124595323481') : (process.env.KAHANI_FB_PAGE_ID || '1449002648300034');

    const fullCaption = `${plan.headline}\n\n${plan.caption}\n\n${plan.engagementQuestion}\n\n.\n.\n${plan.hashtags}`;

    let liveInstagramUrl = '';
    let fbVideoId: string | undefined = undefined;

    if (igUserId && accessToken) {
      try {
        console.log(`\n[Publishing] Publishing Reel to Instagram...`);
        const containerRes = await axios.post(`https://graph.facebook.com/v22.0/${igUserId}/media`, {
          media_type: 'REELS',
          video_url: publicAssetUrl,
          caption: fullCaption,
          share_to_feed: true,
          access_token: accessToken,
        });

        const creationId = containerRes.data.id;
        let isReady = false;
        let attempts = 0;
        while (!isReady && attempts < 35) {
          attempts++;
          await new Promise(r => setTimeout(r, 4000));
          const stRes = await axios.get(`https://graph.facebook.com/v22.0/${creationId}`, {
            params: { fields: 'status_code,status', access_token: accessToken },
          });
          const st = stRes.data.status_code;
          if (st === 'FINISHED') isReady = true;
          else if (st === 'ERROR') throw new Error('Instagram Reel processing failed');
        }

        const pubRes = await axios.post(`https://graph.facebook.com/v22.0/${igUserId}/media_publish`, {
          creation_id: creationId,
          access_token: accessToken,
        });

        const postMeta = await axios.get(`https://graph.facebook.com/v22.0/${pubRes.data.id}`, {
          params: { fields: 'permalink', access_token: accessToken },
        });
        liveInstagramUrl = postMeta.data?.permalink || '';
        console.log(`[Publishing] ✓ Live Instagram Reel: ${liveInstagramUrl}`);
      } catch (err: any) {
        console.error(`[Publishing] Instagram publish error:`, err.response?.data?.error?.message || err.message);
      }
    }

    if (fbPageId && accessToken) {
      try {
        const id = await FacebookPagePublisher.publishVideo(
          fbPageId,
          accessToken,
          publicAssetUrl,
          plan.headline,
          fullCaption
        );
        if (id) fbVideoId = id;
      } catch (err: any) {
        console.error(`[Publishing] Facebook publish error:`, err.message);
      }
    }

    // 7. YouTube Shorts Syndication
    let youtubeShortUrl: string | undefined = undefined;
    try {
      const ytPublisher = new YouTubeShortsPublisher();
      const ytRes = await ytPublisher.uploadShort({
        videoPath,
        title: plan.headline,
        description: fullCaption,
        tags: isTech ? ['Tech', 'Engineering', 'Shorts'] : ['Ramayana', 'HindiStory', 'Shorts'],
        channelType: isTech ? 'TECH' : 'STORY',
      });
      if (ytRes) youtubeShortUrl = ytRes.shortUrl;
    } catch {}

    // 8. Update Monetization Dashboard
    const tracker = new MonetizationTracker();
    tracker.generateRevenueDashboard();

    // 9. Save Run Report
    const reportPath = path.resolve('reports/LATEST_CLONE_RUN.md');
    const reportContent = `# 🚀 ViralX Cloned Reel Execution Report
*Generated: ${new Date().toLocaleString()}*

---

## 🎬 Cloned Post Overview
- **Headline:** **${plan.headline}**
- **Target Channel:** \`${channel}\`
- **Source Reference:** ${deconstruction.sourceUrl}
- **Predicted Retention Score:** **${deconstruction.hook.predictedRetentionScore}/100**
- **Live Instagram Reel:** ${liveInstagramUrl ? `[Watch on Instagram](${liveInstagramUrl})` : 'Simulated / Staged'}
- **Facebook Video ID:** \`${fbVideoId || 'N/A'}\`
- **YouTube Short:** ${youtubeShortUrl ? `[Watch on YouTube Shorts](${youtubeShortUrl})` : 'N/A'}
- **Public Video CDN:** [Download Video](${publicAssetUrl})

---

## 🎙️ Spoken Script
> "${plan.voiceoverScript}"

---

## 🖼️ Scene Breakdown
${plan.scenes.map((s, i) => `### Scene ${i + 1}: ${s.badge} - ${s.title}\n- **Subtext:** ${s.description}\n- **Prompt:** ${s.visualPrompt}\n`).join('\n')}

---

## 🏷️ Caption
\`\`\`text
${fullCaption}
\`\`\`
`;
    fs.writeFileSync(reportPath, reportContent, 'utf-8');

    // Clean up temporary image files
    sceneCardPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p));

    return {
      headline: plan.headline,
      channel,
      videoPath,
      publicAssetUrl,
      instagramLiveUrl: liveInstagramUrl,
      facebookVideoId: fbVideoId,
      youtubeShortUrl,
      runReportPath: reportPath,
    };
  }

  private buildFallbackPlan(adaptation: any, channel: ChannelType): SynthesizedReelPlan {
    const isTech = channel === 'TECH_MEME_CHANNEL';
    return {
      headline: adaptation.conceptHeadline || (isTech ? 'बहते पानी में ब्रिज का पिलर कैसे बनता है? 😱🌉' : 'समुद्र मंथन का रहस्य: अमृत और विष की कथा 🌟'),
      targetChannel: channel,
      voiceoverScript: isTech
        ? 'क्या आपने कभी सोचा है कि 50 फुट गहरे बहते पानी के बीच ब्रिज का भारी पिलर कैसे खड़ा होता है? इसके लिए इंजीनियर्स इस्तेमाल करते हैं कॉफरडैम तकनीक। सबसे पहले स्टील की दीवारों को नदी में ठोककर घेरा बनाया जाता है, फिर पानी को बाहर निकाला जाता है और सूखी जमीन पर पिलर की मजबूत नींव तैयार होती है!'
        : 'जब देवताओं की शक्ति क्षीण होने लगी, तब भगवान विष्णु के सुझाव पर देवों और दानवों ने मिलकर समुद्र मंथन किया। मंदराचल पर्वत को मथानी और वासुकी नाग को रस्सी बनाया गया। मंथन से चौदह दिव्य रत्न निकले और अंत में अमृत कलश के साथ भगवान धन्वंतरि प्रकट हुए। सीख: सत्य और धैर्य से असंभव भी संभव हो जाता है।',
      scenes: [
        {
          badge: '✨ शुरुआत',
          title: isTech ? 'नदी में विशाल पिलर' : 'देवताओं का संकट',
          description: isTech ? 'बहते पानी के बीच असंभव निर्माण' : 'देवताओं और असुरों का ऐतिहासिक मंथन',
          visualPrompt: isTech ? 'River bridge foundation construction' : 'Samudra Manthan with Mount Mandara',
        },
        {
          badge: '⚡ चुनौती',
          title: isTech ? 'कॉफरडैम तकनीक' : 'वासुकी नाग और मंदराचल',
          description: isTech ? 'स्टील की दीवारें ठोकना' : 'विष हलाहल का प्राकट्य',
          visualPrompt: isTech ? 'Pounding steel sheets into riverbed' : 'Great serpent around mountain',
        },
        {
          badge: '🔥 मोड़',
          title: isTech ? 'पानी बाहर निकालना' : 'भगवान शिव का विषपान',
          description: isTech ? 'सूखी जमीन पर गहरी खुदाई' : 'नीलकंठ महादेव का त्याग',
          visualPrompt: isTech ? 'Heavy pumps draining water' : 'Lord Shiva consuming poison',
        },
        {
          badge: '🌟 सीख व अंत',
          title: isTech ? 'मजबूत कंक्रीट नींव' : 'अमृत कलश का प्राकट्य',
          description: isTech ? 'इंजीनियरिंग का कमाल। सीख: सही तकनीक से हर चुनौती आसान।' : 'सत्य और धर्म की विजय। सीख: धैर्य से हर संकट का समाधान संभव।',
          visualPrompt: isTech ? 'Finished solid concrete pillar' : 'Divine Amrit Kalash emerging',
        },
      ],
      caption: isTech
        ? '50 फुट गहरे बहते पानी के बीच ब्रिज का पिलर कैसे खड़ा होता है? जानिए कॉफरडैम इंजीनियरिंग का रहस्य!'
        : 'समुद्र मंथन का दिव्य रहस्य: जब विषपान कर भगवान शिव नीलकंठ कहलाए!',
      hashtags: isTech
        ? '#CivilEngineering #BridgeConstruction #TechFacts #OfficeSeGharTak #ViralReels #ScienceGyan'
        : '#SamudraManthan #Ramayana #ShriRam #KahaniKiDuniya #SanatanDharma #MoralStories',
      engagementQuestion: isTech
        ? 'क्या आपको सिविल इंजीनियरिंग का यह तरीका पहले से पता था? कमेंट्स में बताएं!'
        : 'हर-हर महादेव! क्या आपको समुद्र मंथन के चौदह रत्नों के नाम याद हैं?',
    };
  }
}
