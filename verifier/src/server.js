// Public verifier HTTP API. The app opens /attest in a new tab (DeWEB sites block off-chain fetches by default)
// or fetches it when the gateway allows. Output: JSON, or a small HTML page with the signature to copy.
import http from 'node:http';
import { connect, loadSigner, chainNow } from './chain.js';
import { attest } from './attest.js';
import { allowedOrigin, parseExtraOrigins, clientIp, rateLimiter, setCors } from './http.js';

import { pathToFileURL } from 'node:url';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function page(r) {
  const ok = !!r.signature;
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Nailpost verifier</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 24px;color:#171717;background:#fafafa}
code,textarea{font:13px/1.5 ui-monospace,monospace}textarea{width:100%;height:96px;padding:12px;border:1px solid #e5e5e5;border-radius:8px;background:#fff}
.k{color:#737373}</style>
<h1 style="font-weight:500;font-size:22px">Deal ${esc(r.dealId)}: ${ok ? 'proof ready' : 'no proof'}</h1>
<p class="k">Check: ${esc(r.kind)} · post ${esc(r.postId || '-')} · chain time ${esc(r.checkedAt)}</p>
${ok ? `<p>Copy this proof back into Nailpost.</p><textarea readonly>${esc(JSON.stringify({ dealId: r.dealId, postId: r.postId, verdict: r.verdict, index: r.index, checkedAt: r.checkedAt, signature: r.signature }))}</textarea>` : ''}
<p>${r.reasons?.length ? 'Notes: ' + r.reasons.map(esc).join('; ') : (ok ? 'All terms met on both sources.' : 'No signature was issued.')}</p>`;
}

async function health(ctx) {
  let block = null, error = null;
  try { block = await chainNow(ctx.provider); } catch (e) { error = String(e.message || e); }
  return {
    ok: !error,
    service: 'nailpost-verifier',
    verifier: ctx.signer.address,
    escrow: ctx.cfg.escrow,
    chainTime: block,
    rpc: (() => { try { return new URL(ctx.cfg.rpc).host } catch { return 'configured' } })(),
    ...(error ? { error } : {}),
  };
}

function json(res, req, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  const payload = JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
  if (req.method === 'HEAD') return res.end();
  res.end(payload);
}

/** Builds the HTTP server. `fetchImpl` is injectable so tests can stub the X sources. */
export function makeServer(ctx, { extraOrigins = [], attestRate = 20, fetchImpl } = {}) {
const attestLimit = rateLimiter({ limit: attestRate, windowMs: 60_000 });
const healthLimit = rateLimiter({ limit: 120, windowMs: 60_000 });
return http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const origin = allowedOrigin(req.headers.origin, extraOrigins);
  setCors(res, origin);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end('method not allowed'); }

  const ip = clientIp(req);
  const bucket = url.pathname === '/health' ? healthLimit : attestLimit;
  const rl = bucket(`${url.pathname}:${ip}`);
  res.setHeader('x-ratelimit-remaining', String(rl.remaining));
  if (!rl.ok) { res.setHeader('retry-after', String(rl.retryAfter)); return json(res, req, 429, { error: 'Too many requests. Try again shortly.' }); }

  try {
    if (url.pathname === '/health') return json(res, req, 200, await health(ctx));
    if (url.pathname !== '/attest') { res.statusCode = 404; return res.end('not found'); }
    const kind = url.searchParams.get('kind') || 'post';
    if (!['post', 'tranche', 'check'].includes(kind)) throw new Error('kind must be post, tranche or check');
    const r = await attest(ctx, { dealId: url.searchParams.get('deal'), post: url.searchParams.get('post'), kind, index: url.searchParams.get('index') }, fetchImpl);
    if (url.searchParams.get('format') === 'html') { res.setHeader('content-type', 'text/html; charset=utf-8'); return req.method === 'HEAD' ? res.end() : res.end(page(r)); }
    json(res, req, 200, r);
  } catch (e) {
    json(res, req, 400, { error: String(e.message || e) });
  }
});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ctx = { ...connect(), signer: loadSigner() };
  const port = Number(process.env.PORT || 8787);
  makeServer(ctx, { extraOrigins: parseExtraOrigins(process.env.CORS_ORIGINS), attestRate: Number(process.env.ATTEST_RATE || 20) }).listen(port, () => {
    // Never log the key. The address is public.
    console.log(`Nailpost verifier on :${port} as ${ctx.signer.address}`);
  });
}
