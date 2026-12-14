import axios from 'axios';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';

export interface HostAssetOptions {
  tagPrefix?: string;
  notes?: string;
  repo?: string;
  token?: string;
  mimeType?: string;
  tag?: string;
}

export class GitHubAssetHost {
  /**
   * Resolves the appropriate MIME type for the given file path.
   */
  public static getMimeType(filePath: string): string {
    const ext = path.extname(filePath).toLowerCase();
    switch (ext) {
      case '.mp4':
        return 'video/mp4';
      case '.png':
        return 'image/png';
      case '.jpg':
      case '.jpeg':
        return 'image/jpeg';
      case '.mp3':
        return 'audio/mpeg';
      case '.wav':
        return 'audio/wav';
      case '.json':
        return 'application/json';
      default:
        return 'application/octet-stream';
    }
  }

  /**
   * Uploads an asset (video/image) to GitHub Releases.
   * Prioritizes direct GitHub REST API (no gh CLI binary dependency).
   * Falls back to gh CLI if installed, or Cloud Run WEBHOOK_URL static media serving.
   */
  public static async hostAssetOnGitHub(
    filePath: string,
    title: string,
    options?: HostAssetOptions
  ): Promise<string> {
    const resolvedPath = path.resolve(filePath);
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`Asset file does not exist on disk: ${filePath}`);
    }

    const repo =
      options?.repo ||
      process.env.GITHUB_REPOSITORY ||
      CONFIG.github?.repository ||
      'Arjun-chaurasiya/insta-agent';

    const token =
      options?.token ||
      process.env.GH_TOKEN ||
      process.env.GITHUB_TOKEN ||
      CONFIG.github?.token ||
      '';

    const prefix = options?.tagPrefix || 'asset';
    const tag = options?.tag || `${prefix}-${Date.now()}`;
    const cleanTitle = title.replace(/[\r\n]+/g, ' ').slice(0, 60).trim();
    const notes = options?.notes || 'Reelsmith Automated Reel Asset';
    const fileName = path.basename(resolvedPath);
    const mimeType = options?.mimeType || this.getMimeType(resolvedPath);
    const stats = fs.statSync(resolvedPath);

    console.log(`[GitHubAssetHost] Hosting asset "${fileName}" (${(stats.size / 1024 / 1024).toFixed(2)} MB) to release "${tag}" on ${repo}...`);

    let restApiError: string | null = null;

    // 1. Primary Strategy: GitHub REST API (100% Native, no external CLI dependency)
    if (token) {
      try {
        console.log(`[GitHubAssetHost] Using GitHub REST API for release creation & asset upload...`);
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'insta-agent',
        };

        // A. Create or Retrieve Release
        let releaseId: number | null = null;
        let baseUploadUrl: string | null = null;

        try {
          const createRes = await axios.post(
            `https://api.github.com/repos/${repo}/releases`,
            {
              tag_name: tag,
              name: cleanTitle,
              body: notes,
              draft: false,
              prerelease: false,
            },
            { headers, timeout: 30000 }
          );
          releaseId = createRes.data?.id;
          const rawUploadUrl = createRes.data?.upload_url || '';
          baseUploadUrl = rawUploadUrl ? rawUploadUrl.split('{')[0] : null;
        } catch (createErr: any) {
          // If release already exists for this tag, fetch it
          if (createErr.response?.status === 422) {
            console.log(`[GitHubAssetHost] Release tag "${tag}" already exists, retrieving existing release...`);
            const getRes = await axios.get(
              `https://api.github.com/repos/${repo}/releases/tags/${tag}`,
              { headers, timeout: 20000 }
            );
            releaseId = getRes.data?.id;
            const rawUploadUrl = getRes.data?.upload_url || '';
            baseUploadUrl = rawUploadUrl ? rawUploadUrl.split('{')[0] : null;

            // Check if asset already uploaded
            const existingAsset = (getRes.data?.assets || []).find((a: any) => a.name === fileName);
            if (existingAsset?.browser_download_url) {
              console.log(`[GitHubAssetHost] ✓ Found existing uploaded asset CDN URL: ${existingAsset.browser_download_url}`);
              return existingAsset.browser_download_url;
            }
          } else {
            throw createErr;
          }
        }

        if (!releaseId) {
          throw new Error('Failed to retrieve or create GitHub release ID');
        }

        const uploadEndpoint =
          baseUploadUrl || `https://uploads.github.com/repos/${repo}/releases/${releaseId}/assets`;

        // B. Upload Asset Binary
        console.log(`[GitHubAssetHost] Uploading binary to ${uploadEndpoint}?name=${encodeURIComponent(fileName)}...`);
        const fileBuffer = fs.readFileSync(resolvedPath);

        const uploadRes = await axios.post(
          `${uploadEndpoint}?name=${encodeURIComponent(fileName)}`,
          fileBuffer,
          {
            headers: {
              ...headers,
              'Content-Type': mimeType,
              'Content-Length': stats.size.toString(),
            },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 120000,
          }
        );

        const publicUrl =
          uploadRes.data?.browser_download_url ||
          `https://github.com/${repo}/releases/download/${tag}/${fileName}`;

        console.log(`[GitHubAssetHost] ✓ Direct GitHub Releases CDN URL ready: ${publicUrl}`);
        await this.warmupCdnAsset(publicUrl);
        return publicUrl;
      } catch (restErr: any) {
        restApiError = restErr.response?.data?.message || restErr.message;
        console.warn(`[GitHubAssetHost] REST API upload failed: ${restApiError}`);
      }
    } else {
      restApiError = 'No GitHub token (GH_TOKEN or GITHUB_TOKEN) provided in environment';
      console.warn(`[GitHubAssetHost] ${restApiError}.`);
    }

    // 2. Secondary Strategy: gh CLI (if installed on host)
    let cliError: string | null = null;
    let ghAvailable = false;
    try {
      execSync('which gh', { stdio: 'pipe' });
      ghAvailable = true;
    } catch {}

    if (ghAvailable) {
      try {
        console.log(`[GitHubAssetHost] Attempting upload via 'gh' CLI...`);
        const safeTitle = cleanTitle.replace(/["$`\\]/g, '');
        const safeNotes = notes.replace(/["$`\\]/g, '');
        const cmd = `gh release create "${tag}" "${resolvedPath}" --title "${safeTitle}" --notes "${safeNotes}" -R "${repo}"`;

        execSync(cmd, {
          stdio: 'pipe',
          env: {
            ...process.env,
            GH_TOKEN: token || process.env.GH_TOKEN,
            GITHUB_TOKEN: token || process.env.GITHUB_TOKEN,
          },
          timeout: 120000,
        });

        const publicUrl = `https://github.com/${repo}/releases/download/${tag}/${fileName}`;
        console.log(`[GitHubAssetHost] ✓ Direct CDN URL ready via gh CLI: ${publicUrl}`);
        await this.warmupCdnAsset(publicUrl);
        return publicUrl;
      } catch (cliErr: any) {
        cliError = cliErr.message;
        console.warn(`[GitHubAssetHost] gh CLI upload failed: ${cliError}`);
      }
    } else {
      cliError = 'gh CLI not installed or not in PATH';
    }

    // 3. Fallback Strategy: Webhook / Cloud Run Public Media URL
    const webhookUrl = process.env.WEBHOOK_URL;
    if (webhookUrl) {
      const publicUrl = `${webhookUrl.replace(/\/+$/, '')}/media/${fileName}`;
      console.log(`[GitHubAssetHost] ✓ Fallback to Cloud Run public media URL: ${publicUrl}`);
      return publicUrl;
    }

    // 4. Exhaustion: Raise explicit actionable error
    throw new Error(
      `Failed to host asset "${fileName}". ` +
      `REST API: ${restApiError || 'Failed'}; ` +
      `gh CLI: ${cliError || 'Failed'}. ` +
      `Please ensure GITHUB_TOKEN or GH_TOKEN is configured in environment secrets.`
    );
  }

  /**
   * Warms up GitHub Releases CDN and waits until the asset is fully propagated and reachable
   * before passing it to Meta / Instagram crawlers, preventing transient 500 / code 1 ingestion errors.
   */
  public static async warmupCdnAsset(url: string, maxAttempts = 6): Promise<void> {
    // Throws if the asset never becomes reachable so a dead URL is never sent to Meta.
    console.log(`[GitHubAssetHost] Warming up CDN and verifying asset accessibility...`);
    for (let i = 1; i <= maxAttempts; i++) {
      try {
        const res = await axios.get(url, {
          maxRedirects: 5,
          timeout: 15000,
          headers: {
            'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
            'Accept': '*/*',
          },
          responseType: 'arraybuffer',
        });
        if (res.status === 200 && res.data?.length > 100) {
          console.log(`[GitHubAssetHost] ✓ CDN asset warmed and verified (${res.data.length} bytes, attempt ${i}/${maxAttempts}).`);
          return;
        }
      } catch (err: any) {
        console.log(`[GitHubAssetHost] CDN propagation in progress (attempt ${i}/${maxAttempts}). Waiting...`);
      }
      await new Promise(r => setTimeout(r, 2500));
    }
    throw new Error(`Hosted asset is not reachable after ${maxAttempts} checks: ${url}`);
  }

  /**
   * Deletes the GitHub release + tag behind a URL returned by hostAssetOnGitHub.
   * Call only after a successful publish. Non-GitHub URLs (webhook fallback) are ignored.
   * Never throws: cleanup must not turn a successful publish into a failure.
   */
  public static async deleteHostedAsset(publicUrl: string, options?: { token?: string }): Promise<void> {
    const m = publicUrl.match(/github\.com\/([^/]+\/[^/]+)\/releases\/download\/([^/]+)\//);
    if (!m) return;
    const [, repo, tag] = m;
    const token = options?.token || process.env.GH_TOKEN || process.env.GITHUB_TOKEN || CONFIG.github?.token || '';
    try {
      if (token) {
        const headers = {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'insta-agent',
        };
        const rel = await axios.get(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, { headers, timeout: 20000 });
        await axios.delete(`https://api.github.com/repos/${repo}/releases/${rel.data.id}`, { headers, timeout: 20000 });
        await axios.delete(`https://api.github.com/repos/${repo}/git/refs/tags/${tag}`, { headers, timeout: 20000 });
      } else {
        execSync(`gh release delete "${tag}" --cleanup-tag -y -R "${repo}"`, { stdio: 'pipe', timeout: 60000 });
      }
      console.log(`[GitHubAssetHost] ✓ Deleted release "${tag}" on ${repo}.`);
    } catch (err: any) {
      console.warn(`[GitHubAssetHost] Could not delete release "${tag}": ${err.response?.data?.message || err.message}`);
    }
  }
}

/**
 * Convenient standalone helper matching legacy function signatures.
 */
export async function hostAssetOnGitHub(
  filePath: string,
  title: string,
  options?: HostAssetOptions
): Promise<string> {
  return GitHubAssetHost.hostAssetOnGitHub(filePath, title, options);
}
