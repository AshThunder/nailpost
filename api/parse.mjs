// Vercel function: POST /api/parse { text } -> { source, draft, errors, spans }
// Gemini runs only here, with GEMINI_API_KEY from the Vercel environment. The key never reaches the
// browser and is never logged. Any failure (no key, timeout, rate limit, bad JSON, invalid draft)
// returns the deterministic regex parse instead. Nothing is funded from this endpoint.
import { regexParse, coerceDraft, validateDraft, SYSTEM_PROMPT } from '../app/src/lib/parse.js';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const PER_MIN = 6, PER_DAY = 60, GLOBAL_PER_MIN = 60;
const hits = new Map();
let global = [];

/** Best-effort in-memory limiter (per warm instance): 6/min and 60/day per IP, 60/min overall. */
export function allow(ip, now = Date.now()) {
  global = global.filter((t) => now - t < 60_000);
  const list = (hits.get(ip) || []).filter((t) => now - t < 86_400_000);
  const lastMin = list.filter((t) => now - t < 60_000).length;
  if (lastMin >= PER_MIN || list.length >= PER_DAY || global.length >= GLOBAL_PER_MIN) { hits.set(ip, list); return false; }
  list.push(now); global.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return true;
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    total: { type: 'NUMBER' }, perSlot: { type: 'NUMBER' }, token: { type: 'STRING', enum: ['USDC', 'USDT', 'USDT0'] },
    slots: { type: 'INTEGER' }, durationDays: { type: 'INTEGER' }, postWindowDays: { type: 'INTEGER' }, stages: { type: 'BOOLEAN' },
    split: { type: 'ARRAY', items: { type: 'NUMBER' } }, link: { type: 'STRING' }, tag: { type: 'STRING' }, text: { type: 'STRING' },
    about: { type: 'STRING' }, handles: { type: 'ARRAY', items: { type: 'STRING' } }, wallets: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['total', 'slots', 'token', 'durationDays', 'stages', 'split', 'link', 'tag', 'text', 'handles'],
};

export async function gemini(text, key, fetchImpl = fetch, timeoutMs = 8000) {
  const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 400, responseMimeType: 'application/json', responseSchema: SCHEMA },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`gemini http ${r.status}`);
  const j = await r.json();
  const out = j?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!out) throw new Error('gemini empty');
  return JSON.parse(out);
}

/** Core logic, separate from the HTTP wrapper so it can be tested. */
export async function parseCampaign(text, { key, ip = 'x', fetchImpl } = {}) {
  const clean = String(text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 500);
  const local = regexParse(clean);
  const fallback = (reason) => ({ source: 'fallback', reason, draft: local.draft, errors: validateDraft(local.draft).errors, spans: local.spans });
  if (!clean) return fallback('empty');
  if (!key) return fallback('no-key');
  if (!allow(ip)) return fallback('rate-limited');
  try {
    const draft = coerceDraft(await gemini(clean, key, fetchImpl));
    // Never let the model add creators or rules the sentence does not contain.
    const lower = clean.toLowerCase();
    draft.handles = draft.handles.filter((h) => lower.includes('@' + h) || lower.includes(h));
    draft.wallets = draft.wallets.filter((w) => lower.includes(w.toLowerCase()));
    if (draft.link && !lower.includes(draft.link.toLowerCase().split('/')[0])) draft.link = local.draft.link;
    if (draft.tag && !lower.includes(draft.tag.toLowerCase())) draft.tag = local.draft.tag;
    if (draft.text && !lower.includes(draft.text.toLowerCase())) draft.text = local.draft.text;
    return { source: 'gemini', draft, errors: validateDraft(draft).errors, spans: local.spans };
  } catch (e) {
    return fallback(/timeout|abort/i.test(String(e?.name) + String(e?.message)) ? 'timeout' : 'error');
  }
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  if (req.method !== 'POST') { res.statusCode = 405; res.setHeader('allow', 'POST'); return res.end(JSON.stringify({ error: 'POST only' })); }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  if (!body || typeof body !== 'object') {
    const chunks = []; for await (const c of req) chunks.push(c);
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { body = {}; }
  }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const out = await parseCampaign(body.text, { key: process.env.GEMINI_API_KEY, ip });
  res.statusCode = 200;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(out));
}
