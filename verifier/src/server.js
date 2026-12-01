// Verifier HTTP API. The app opens /attest in a new tab (DeWEB sites block off-chain fetches by default)
// or fetches it when the gateway allows. Output: JSON, or a small HTML page with the signature to copy.
import http from 'node:http';
import { connect, loadSigner } from './chain.js';
import { attest } from './attest.js';

const ctx = { ...connect(), signer: loadSigner() };
const port = Number(process.env.PORT || 8787);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function page(r) {
  const ok = !!r.signature;
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Nailpost verifier</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 24px;color:#171717;background:#fafafa}
code,textarea{font:13px/1.5 ui-monospace,monospace}textarea{width:100%;height:96px;padding:12px;border:1px solid #e5e5e5;border-radius:8px;background:#fff}
.k{color:#737373}</style>
<h1 style="font-weight:500;font-size:22px">Deal ${esc(r.dealId)}: ${ok ? 'proof ready' : 'no proof'}</h1>
<p class="k">Check: ${esc(r.kind)} · post ${esc(r.postId || '-')} · chain time ${esc(r.checkedAt)}</p>
${ok ? `<p>Copy this proof back into Nailpost.</p><textarea readonly>${esc(JSON.stringify({ dealId: r.dealId, postId: r.postId, verdict: r.verdict, checkedAt: r.checkedAt, signature: r.signature }))}</textarea>` : ''}
<p>${r.reasons?.length ? 'Notes: ' + r.reasons.map(esc).join('; ') : 'All terms met on both sources.'}</p>`;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('access-control-allow-origin', '*');
  try {
    if (url.pathname === '/health') return res.end(JSON.stringify({ ok: true, verifier: ctx.signer.address }));
    if (url.pathname !== '/attest') { res.statusCode = 404; return res.end('not found'); }
    const kind = url.searchParams.get('kind') || 'post';
    if (!['post', 'hold', 'check'].includes(kind)) throw new Error('kind must be post, hold or check');
    const r = await attest(ctx, { dealId: url.searchParams.get('deal'), post: url.searchParams.get('post'), kind });
    if (url.searchParams.get('format') === 'html') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(page(r)); }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(r, (k, v) => (typeof v === 'bigint' ? v.toString() : v)));
  } catch (e) {
    res.statusCode = 400;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: String(e.message || e) }));
  }
}).listen(port, () => console.log(`Nailpost verifier on :${port} as ${ctx.signer.address}`));
