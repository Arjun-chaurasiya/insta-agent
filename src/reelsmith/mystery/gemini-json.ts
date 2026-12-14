import axios from 'axios';
import { CONFIG } from '../config.js';

const FALLBACK_MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash'];
const ATTEMPTS_PER_MODEL = 2;

/** True for errors worth retrying: rate limits, server overload (503) and network timeouts. */
export function isTransientGeminiError(err: any): boolean {
  const status = err?.response?.status;
  return !status || status === 429 || status >= 500;
}

/**
 * Calls Gemini for a JSON response. Retries transient failures with backoff, then moves to the next
 * model, so one overloaded model (HTTP 503) no longer stops the whole run.
 */
export async function callGeminiJson(prompt: string, temperature: number, timeoutMs: number): Promise<string> {
  const models = Array.from(new Set([CONFIG.gemini.model, ...FALLBACK_MODELS]));
  let lastErr = '';
  for (const model of models) {
    for (let attempt = 1; attempt <= ATTEMPTS_PER_MODEL; attempt++) {
      try {
        const res = await axios.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${CONFIG.gemini.apiKey}`,
          { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature } },
          { timeout: timeoutMs }
        );
        const text = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text;
        lastErr = `${model}: empty response`;
        break; // an empty answer will not improve on retry; try the next model
      } catch (err: any) {
        lastErr = `${model}: ${err.response?.status || ''} ${err.response?.data?.error?.message || err.message}`.trim();
        console.warn(`[Gemini] ${lastErr} (attempt ${attempt}/${ATTEMPTS_PER_MODEL})`);
        if (!isTransientGeminiError(err)) break;
        if (attempt < ATTEMPTS_PER_MODEL) await new Promise(r => setTimeout(r, 3000 * attempt));
      }
    }
  }
  throw new Error(`All Gemini models failed. Last: ${lastErr}`);
}
