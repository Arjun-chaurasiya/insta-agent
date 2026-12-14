import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import dotenv from 'dotenv';
import { GitHubAssetHost } from './github-asset-host.js';

dotenv.config();

export class CustomVideoPublisher {
  /**
   * Hosts a local video file on GitHub Releases to obtain a public direct download URL
   * that Meta Graph API can fetch.
   */
  public static async hostAssetOnGitHub(filePath: string, title: string): Promise<string> {
    console.log(`[Asset Host] Preparing to host video asset on GitHub Releases...`);
    const cleanFileName = path.basename(filePath);
    const tmpCopyPath = path.join('/tmp', cleanFileName);

    if (filePath !== tmpCopyPath) {
      fs.copyFileSync(filePath, tmpCopyPath);
    }

    return GitHubAssetHost.hostAssetOnGitHub(tmpCopyPath, title, {
      tagPrefix: 'reel',
      notes: 'Automated reel content asset',
    });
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
}
