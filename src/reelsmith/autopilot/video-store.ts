import axios from 'axios';
import express from 'express';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { GoogleAuth } from 'google-auth-library';

/**
 * Private storage for generated videos. Drafts must not be public (the GitHub repo is public), so:
 *  - VIDEO_BUCKET set: a private Google Cloud Storage bucket, read with the service account's
 *    credentials and streamed to the dashboard through an authenticated route.
 *  - unset (local development): the file stays on local disk.
 * A public copy is only made at publish time, because Instagram has to fetch a public URL.
 * Refs look like "gs://bucket/key", "file:/abs/path" or (legacy) "https://...".
 */
const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] });

export function storageMode(): 'gcs' | 'local' {
  return process.env.VIDEO_BUCKET ? 'gcs' : 'local';
}

function parseGs(ref: string): { bucket: string; key: string } {
  const m = ref.match(/^gs:\/\/([^/]+)\/(.+)$/);
  if (!m) throw new Error(`not a gs:// ref: ${ref}`);
  return { bucket: m[1], key: m[2] };
}

/** google-auth-library returns a fetch Headers object; axios wants a plain record. */
async function authHeaders(url: string): Promise<Record<string, string>> {
  const h: any = await auth.getRequestHeaders(url);
  return typeof h?.entries === 'function' ? Object.fromEntries(h.entries()) : { ...h };
}

const objectUrl = (bucket: string, key: string) => `https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(key)}?alt=media`;

export async function saveVideo(localPath: string, key: string): Promise<string> {
  const bucket = process.env.VIDEO_BUCKET;
  if (!bucket) {
    // Copy out of the render workspace so a later render can't overwrite it
    const dir = path.resolve('data/reelsmith/videos');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, key.replace(/[^a-zA-Z0-9._-]/g, '_'));
    fs.copyFileSync(localPath, dest);
    return `file:${dest}`;
  }
  const client = await auth.getClient();
  await client.request({
    url: `https://storage.googleapis.com/upload/storage/v1/b/${bucket}/o?uploadType=media&name=${encodeURIComponent(key)}`,
    method: 'POST',
    headers: { 'Content-Type': 'video/mp4' },
    data: fs.readFileSync(localPath),
  });
  return `gs://${bucket}/${key}`;
}

/** Copies the video to a local temp file (for publishing or YouTube upload). Caller deletes it. */
export async function downloadVideo(ref: string): Promise<string> {
  const dest = path.join(os.tmpdir(), `rs-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`);
  if (ref.startsWith('file:')) {
    fs.copyFileSync(ref.slice(5), dest); // a copy, since the caller deletes it
    return dest;
  }
  const url = ref.startsWith('gs://') ? objectUrl(parseGs(ref).bucket, parseGs(ref).key) : ref;
  const headers = ref.startsWith('gs://') ? await authHeaders(url) : {};
  const res = await axios.get(url, { headers, responseType: 'arraybuffer', timeout: 180000 });
  fs.writeFileSync(dest, Buffer.from(res.data));
  return dest;
}

/** Streams a stored video with HTTP Range support so the browser player can seek. */
export async function streamVideo(ref: string, req: express.Request, res: express.Response): Promise<void> {
  if (ref.startsWith('file:')) {
    const file = ref.slice(5);
    if (!fs.existsSync(file)) return void res.status(404).json({ error: 'video file no longer on this machine' });
    return void res.sendFile(file, { headers: { 'Cache-Control': 'private, max-age=300' } });
  }
  if (ref.startsWith('https://')) return void res.redirect(ref);

  const { bucket, key } = parseGs(ref);
  const url = objectUrl(bucket, key);
  const headers = await authHeaders(url);
  if (req.headers.range) headers.Range = req.headers.range;
  const upstream = await axios.get(url, { headers, responseType: 'stream', validateStatus: s => s < 500 });
  if (upstream.status >= 400) return void res.status(upstream.status === 404 ? 404 : 502).json({ error: 'video unavailable' });
  res.status(upstream.status);
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    if (upstream.headers[h]) res.setHeader(h, upstream.headers[h]);
  }
  res.setHeader('Cache-Control', 'private, max-age=300');
  upstream.data.pipe(res);
}
