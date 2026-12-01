// Reads one public X post from two independent public sources and checks it against a deal's terms.
// Sources: X's embed service (cdn.syndication.twimg.com) and FxTwitter (api.fxtwitter.com). No API key.

const UA = { 'user-agent': 'Mozilla/5.0 (Nailpost verifier)' };
const X_EPOCH_MS = 1288834974657n;

/** Post id -> creation time in unix seconds (X ids carry their creation time in ms). */
export function postTime(id) {
  return Number(((BigInt(id) >> 22n) + X_EPOCH_MS) / 1000n);
}

/** Accepts a status URL or a bare id. */
export function parsePostId(input) {
  const s = String(input || '').trim();
  const m = s.match(/status(?:es)?\/(\d{5,25})/) || s.match(/^(\d{5,25})$/);
  if (!m) throw new Error('Not an X post link or id');
  return m[1];
}

function syndicationToken(id) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
}

async function getJson(url, fetchImpl) {
  const r = await fetchImpl(url, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (r.status === 404) return { status: 404 };
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { status: 200, body: await r.json() };
}

export async function fromSyndication(id, fetchImpl = fetch) {
  try {
    const r = await getJson(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${syndicationToken(id)}`, fetchImpl);
    if (r.status === 404 || !r.body || r.body.__typename === 'TweetTombstone' || !r.body.user) return { source: 'syndication', ok: true, found: false };
    const b = r.body;
    let text = b.text || '';
    const urls = (b.entities?.urls || []).map((u) => { if (u.url) text = text.replaceAll(u.url, u.expanded_url); return u.expanded_url; });
    return {
      source: 'syndication', ok: true, found: true,
      post: {
        id: b.id_str, author: b.user.screen_name, text, urls,
        // Long posts come back cut at ~280 characters; only author and time can be checked from this copy.
        truncated: !!b.note_tweet,
        mentions: (b.entities?.user_mentions || []).map((m) => m.screen_name),
        hashtags: (b.entities?.hashtags || []).map((h) => h.text),
      },
    };
  } catch (e) {
    return { source: 'syndication', ok: false, error: String(e.message || e) };
  }
}

export async function fromFx(id, fetchImpl = fetch) {
  try {
    const r = await getJson(`https://api.fxtwitter.com/i/status/${id}`, fetchImpl);
    if (r.status === 404 || !r.body?.tweet) return { source: 'fxtwitter', ok: true, found: false };
    const t = r.body.tweet;
    const facets = t.raw_text?.facets || [];
    return {
      source: 'fxtwitter', ok: true, found: true,
      post: {
        id: t.id, author: t.author?.screen_name, text: t.text || '',
        urls: facets.filter((f) => f.type === 'url').map((f) => f.replacement),
        mentions: facets.filter((f) => f.type === 'mention').map((f) => f.original || f.text || '').map((s) => s.replace(/^@/, '')),
        hashtags: facets.filter((f) => f.type === 'hashtag').map((f) => (f.original || f.text || '').replace(/^#/, '')),
      },
    };
  } catch (e) {
    return { source: 'fxtwitter', ok: false, error: String(e.message || e) };
  }
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const bare = (u) => norm(u).replace(/^https?:\/\//, '').replace(/^www\./, '');

/** Returns the list of unmet terms for one source's view of the post. Empty list = all terms met. */
export function unmetTerms(post, terms, postId) {
  const out = [];
  if (norm(post.author) !== norm(terms.handle).replace(/^@/, '')) out.push(`posted by @${post.author}, not @${terms.handle}`);
  const t = postTime(postId);
  if (t < Number(terms.notBefore)) out.push('posted before the deal window');
  if (t > Number(terms.postBy)) out.push('posted after the deadline');
  const text = norm(post.text);
  if (terms.link) {
    const want = bare(terms.link);
    if (!post.urls.some((u) => bare(u).includes(want)) && !text.includes(want)) out.push(`missing link ${terms.link}`);
  }
  if (terms.tag) {
    const tag = norm(terms.tag);
    const ok = tag.startsWith('@') ? post.mentions.some((m) => norm(m) === tag.slice(1)) || text.includes(tag)
      : tag.startsWith('#') ? post.hashtags.some((h) => norm(h) === tag.slice(1)) || text.includes(tag)
      : text.includes(tag);
    if (!ok) out.push(`missing tag ${terms.tag}`);
  }
  if (terms.text && !text.includes(norm(terms.text))) out.push(`missing text "${terms.text}"`);
  return out;
}

/**
 * Both sources must agree. Returns { outcome: 'pass' | 'fail' | 'inconclusive', reasons, sources }.
 */
export async function checkPost(postId, terms, fetchImpl = fetch) {
  const sources = await Promise.all([fromSyndication(postId, fetchImpl), fromFx(postId, fetchImpl)]);
  const summary = sources.map((s) => {
    const t = s.found && s.post.truncated ? { ...terms, link: '', tag: '', text: '' } : terms;
    return { source: s.source, ok: s.ok, found: s.found ?? null, error: s.error, truncated: s.post?.truncated || false, unmet: s.found ? unmetTerms(s.post, t, postId) : null };
  });
  if (sources.some((s) => !s.ok)) return { outcome: 'inconclusive', reasons: ['a source could not be reached'], sources: summary };
  if (sources.every((s) => !s.found)) return { outcome: 'fail', reasons: ['post not found (deleted or private)'], sources: summary };
  if (sources.some((s) => !s.found)) return { outcome: 'inconclusive', reasons: ['sources disagree on whether the post exists'], sources: summary };
  const unmet = summary.map((s) => s.unmet);
  if (unmet.every((u) => u.length === 0)) return { outcome: 'pass', reasons: [], sources: summary, post: sources[0].post };
  const full = summary.filter((s) => !s.truncated).map((s) => s.unmet);
  if (summary.some((s) => s.truncated) && full.length && full.every((u) => u.length > 0) && summary.filter((s) => s.truncated).every((s) => s.unmet.length === 0)) {
    return { outcome: 'fail', reasons: [...new Set(full.flat())], sources: summary };
  }
  if (unmet.every((u) => u.length > 0)) return { outcome: 'fail', reasons: [...new Set(unmet.flat())], sources: summary };
  return { outcome: 'inconclusive', reasons: ['sources disagree on the post content'], sources: summary };
}
