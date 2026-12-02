/** CORS and in-memory rate limiting for the public verifier. */

export function allowedOrigin(origin, extra = []) {
  if (!origin) return null
  let url
  try { url = new URL(origin) } catch { return null }
  const host = url.hostname.toLowerCase()
  const okHost = host === 'tapekit.org' || host.endsWith('.tapekit.org') || host === 'localhost' || host === '127.0.0.1'
  const okExtra = extra.some((o) => o && o === origin)
  return (okHost || okExtra) && (url.protocol === 'https:' || url.protocol === 'http:') ? origin : null
}

export function parseExtraOrigins(raw) {
  return (raw || '').split(',').map((s) => s.trim()).filter(Boolean)
}

export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim()
  return req.socket?.remoteAddress || 'unknown'
}

/** Token-bucket style limiter: `limit` requests per `windowMs`, counted per key. */
export function rateLimiter({ limit = 20, windowMs = 60_000 } = {}) {
  const hits = new Map()
  return (key) => {
    const now = Date.now()
    const w = hits.get(key)
    if (!w || now - w.start >= windowMs) { hits.set(key, { start: now, n: 1 }); return { ok: true, remaining: limit - 1, retryAfter: 0 } }
    w.n += 1
    if (w.n > limit) return { ok: false, remaining: 0, retryAfter: Math.ceil((w.start + windowMs - now) / 1000) }
    return { ok: true, remaining: limit - w.n, retryAfter: 0 }
  }
}

export function setCors(res, origin) {
  if (origin) {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('vary', 'Origin')
  }
  res.setHeader('access-control-allow-methods', 'GET, OPTIONS')
  res.setHeader('access-control-allow-headers', 'content-type')
  res.setHeader('access-control-max-age', '600')
}
