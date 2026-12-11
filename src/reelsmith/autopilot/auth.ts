import * as crypto from 'crypto';
import express from 'express';
import { AUTOPILOT } from './config.js';

/**
 * Single-owner authentication for the Command Center.
 *  - ADMIN_PASSWORD_HASH: "scrypt$<salt hex>$<hash hex>" (generate with `npm run dashboard:hash-password -- <password>`)
 *  - ADMIN_USERNAME: shown as the approver in audit records (default "admin")
 *  - SESSION_SECRET: optional; otherwise derived from the password hash, so changing the password signs everyone out
 * Sessions are HMAC-signed, httpOnly, SameSite=Strict cookies. Cookie-authenticated writes must also send the
 * X-Reelsmith-CSRF header, which a cross-site form cannot set. The API bearer token (AUTOPILOT_API_TOKEN) still works for automation.
 */
const COOKIE = 'rs_session';
const SESSION_DAYS = 7;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function secret(): Buffer {
  return crypto.createHash('sha256').update(process.env.SESSION_SECRET || `rs-session:${process.env.ADMIN_PASSWORD_HASH || ''}`).digest();
}

const sign = (data: string) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function createSession(user: string, now = Date.now()): string {
  const data = Buffer.from(JSON.stringify({ u: user, exp: now + SESSION_DAYS * 24 * 3600_000 })).toString('base64url');
  return `${data}.${sign(data)}`;
}

export function readSession(token: string | undefined, now = Date.now()): string | null {
  if (!token || !process.env.ADMIN_PASSWORD_HASH) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const good = Buffer.from(sign(data));
  const given = Buffer.from(sig);
  if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return null;
  try {
    const { u, exp } = JSON.parse(Buffer.from(data, 'base64url').toString());
    return typeof u === 'string' && exp > now ? u : null;
  } catch {
    return null;
  }
}

function cookieValue(req: express.Request, name: string): string | undefined {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

function bearerOk(header: string | undefined): boolean {
  if (!AUTOPILOT.apiToken || !header?.startsWith('Bearer ')) return false;
  const a = crypto.createHash('sha256').update(header.slice(7)).digest();
  const b = crypto.createHash('sha256').update(AUTOPILOT.apiToken).digest();
  return crypto.timingSafeEqual(a, b);
}

/** Fixed-window limiter keyed by caller. shortcut: in-memory per instance, so N instances allow N x limit; move to Postgres if scaled out. */
export function rateLimit(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string): boolean => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.reset < now) {
      hits.set(key, { n: 1, reset: now + windowMs });
      if (hits.size > 10_000) hits.clear();
      return true;
    }
    h.n++;
    return h.n <= max;
  };
}

const loginLimiter = rateLimit(5, 15 * 60_000);

export interface AuthedRequest extends express.Request {
  actor?: string;
}

/** Accepts a session cookie (dashboard) or the bearer token (automation, Cloud Scheduler). */
export function requireAuth(req: AuthedRequest, res: express.Response, next: express.NextFunction): void {
  if (bearerOk(req.get('Authorization'))) {
    req.actor = 'api-token';
    return next();
  }
  const user = readSession(cookieValue(req, COOKIE));
  if (!user) return void res.status(401).json({ error: 'not signed in' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Reelsmith-CSRF') !== '1') {
    return void res.status(403).json({ error: 'missing CSRF header' });
  }
  req.actor = user;
  next();
}

export function authRoutes(): express.Router {
  const r = express.Router();
  r.post('/login', (req, res) => {
    if (!process.env.ADMIN_PASSWORD_HASH) return void res.status(503).json({ error: 'ADMIN_PASSWORD_HASH is not configured on the server' });
    if (!loginLimiter(req.ip || 'unknown')) return void res.status(429).json({ error: 'too many attempts, try again in 15 minutes' });
    const { username, password } = req.body || {};
    const expectedUser = process.env.ADMIN_USERNAME || 'admin';
    const ok = typeof password === 'string' && password.length <= 200 && typeof username === 'string' &&
      username === expectedUser && verifyPassword(password, process.env.ADMIN_PASSWORD_HASH);
    if (!ok) return void res.status(401).json({ error: 'wrong username or password' });
    res.cookie(COOKIE, createSession(expectedUser), {
      httpOnly: true,
      sameSite: 'strict',
      secure: req.secure,
      maxAge: SESSION_DAYS * 24 * 3600_000,
      path: '/',
    });
    res.json({ user: expectedUser });
  });
  r.post('/logout', (_req, res) => {
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });
  r.get('/me', (req, res) => {
    const user = readSession(cookieValue(req, COOKIE));
    if (!user) return void res.status(401).json({ error: 'not signed in', configured: Boolean(process.env.ADMIN_PASSWORD_HASH) });
    res.json({ user });
  });
  return r;
}

// CLI: node dist/src/reelsmith/autopilot/auth.js <password>
if (process.argv[1]?.endsWith('autopilot/auth.js')) {
  const pw = process.argv[2];
  if (!pw || pw.length < 12) {
    console.error('Usage: npm run dashboard:hash-password -- <password of at least 12 characters>');
    process.exit(1);
  }
  console.log(`ADMIN_PASSWORD_HASH=${hashPassword(pw)}`);
}
