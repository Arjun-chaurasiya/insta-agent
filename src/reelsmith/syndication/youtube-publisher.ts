import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';

export interface YouTubeUploadOptions {
  videoPath: string;
  title: string;
  description: string;
  tags?: string[];
  channelType: 'TECH' | 'STORY';
}

export interface YouTubeUploadResult {
  videoId: string;
  shortUrl: string;
  videoUrl: string;
}

export class YouTubeShortsPublisher {
  private clientId: string;
  private clientSecret: string;
  private refreshToken: string;

  constructor() {
    this.clientId = process.env.YOUTUBE_CLIENT_ID || '';
    this.clientSecret = process.env.YOUTUBE_CLIENT_SECRET || '';
    this.refreshToken = process.env.YOUTUBE_REFRESH_TOKEN || '';
  }

  public isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret && this.refreshToken);
  }

  /**
   * Refreshes the Google OAuth2 access token using the refresh token.
   */
  private async getAccessToken(): Promise<string> {
    const res = await axios.post('https://oauth2.googleapis.com/token', {
      client_id: this.clientId,
      client_secret: this.clientSecret,
      refresh_token: this.refreshToken,
      grant_type: 'refresh_token',
    });
    return res.data.access_token;
  }

  /**
   * Uploads a 9:16 vertical video as a YouTube Short via the official YouTube v3 Resumable Upload API.
   */
  public async uploadShort(options: YouTubeUploadOptions): Promise<YouTubeUploadResult | null> {
    if (!this.isConfigured()) {
      console.log('\n[YouTube Syndication] Note: YOUTUBE_CLIENT_ID / YOUTUBE_REFRESH_TOKEN not configured.');
      console.log('[YouTube Syndication] Once configured, all 9:16 Reels will automatically auto-publish to YouTube Shorts for AdSense revenue!\n');
      return null;
    }

    try {
      console.log(`\n[YouTube Syndication] Refreshing OAuth access token...`);
      const accessToken = await this.getAccessToken();

      const shortTitle = options.title.length > 80 ? `${options.title.slice(0, 75)}... #Shorts` : `${options.title} #Shorts`;
      const categoryId = options.channelType === 'TECH' ? '28' : '24'; // 28 = Science & Tech, 24 = Entertainment

      console.log(`[YouTube Syndication] Initiating resumable video upload for: "${shortTitle}"...`);
      const initRes = await axios.post(
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
        {
          snippet: {
            title: shortTitle,
            description: `${options.description}\n\n#Shorts #YouTubeShorts`,
            tags: [...(options.tags || []), 'Shorts', 'YouTubeShorts', 'Viral'],
            categoryId,
          },
          status: {
            privacyStatus: 'public',
            selfDeclaredMadeForKids: false,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': 'video/mp4',
          },
        }
      );

      const uploadUrl = initRes.headers['location'];
      if (!uploadUrl) {
        throw new Error('No upload location URL returned by YouTube Resumable Upload API');
      }

      console.log('[YouTube Syndication] Streaming video bytes to YouTube...');
      const videoStream = fs.createReadStream(options.videoPath);
      const videoStats = fs.statSync(options.videoPath);

      const uploadRes = await axios.put(uploadUrl, videoStream, {
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Length': videoStats.size,
        },
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
      });

      const videoId = uploadRes.data?.id;
      if (!videoId) {
        throw new Error('Failed to retrieve video ID from YouTube upload response');
      }

      const shortUrl = `https://youtube.com/shorts/${videoId}`;
      const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;

      console.log(`[YouTube Syndication] ✓ Successfully published to YouTube Shorts!`);
      console.log(`[YouTube Syndication] Live URL: ${shortUrl}\n`);

      return { videoId, shortUrl, videoUrl };
    } catch (err: any) {
      console.warn('[YouTube Syndication] Upload warning:', err.response?.data?.error?.message || err.message);
      return null;
    }
  }
}
