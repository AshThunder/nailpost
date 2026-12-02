import { checkPost, parsePostId } from './x.js';
import { Verdict, chainNow, readDeal, signAttestation, signTranche } from './chain.js';

export const SLOT_TTL = 72 * 3600;

/**
 * kind:
 *  - 'post'    accept a post (deal Funded, slot claimed, author must equal the bound handle) -> post-ok
 *  - 'tranche' recheck at a payout date: still live and on terms -> tranche-ok for that index;
 *              broken -> fail (refunds every unreleased payout)
 *  - 'check'   recheck any time while live: broken -> fail; still live -> no signature
 * Signs only when both public X sources agree. Returns { verdict, signature?, checkedAt, reasons, sources }.
 */
export async function attest({ escrow, provider, signer }, { dealId, post, kind, index }, fetchImpl) {
  if (!['post', 'tranche', 'check'].includes(kind)) throw new Error('kind must be post, tranche or check');
  const deal = await readDeal(escrow, dealId);
  const now = await chainNow(provider);
  const base = { dealId: deal.id, kind, checkedAt: now, deal: { status: deal.status, nextTranche: deal.nextTranche, at: deal.terms.at } };
  const none = (extra, reasons) => ({ ...base, ...extra, verdict: 'none', reasons });

  if (kind === 'post') {
    if (deal.status !== 'Funded') return none({}, [`deal is ${deal.status}`]);
    if (/^0x0{40}$/i.test(deal.terms.kol)) return none({}, ['this slot has not been claimed yet']);
    if (deal.open && now > deal.claimedAt + SLOT_TTL) return none({}, ['the claim on this slot lapsed (72h without an accepted post)']);
  } else if (deal.status !== 'Live') {
    return none({}, [`deal is ${deal.status}`]);
  }

  let idx = deal.nextTranche;
  if (kind === 'tranche') {
    if (index != null && index !== '' && Number(index) !== idx) return none({}, [`next payout is #${idx + 1}, not #${Number(index) + 1}`]);
    if (now < deal.terms.at[idx]) return none({ index: idx }, [`payout #${idx + 1} is due at ${deal.terms.at[idx]}`]);
  }

  const postId = kind === 'post' ? parsePostId(post) : deal.postId;
  if (kind === 'post' && now > deal.terms.postBy) return none({ postId }, ['post deadline passed']);

  const res = await checkPost(postId, deal.terms, fetchImpl);
  const out = { ...base, postId, outcome: res.outcome, reasons: res.reasons, sources: res.sources, ...(kind === 'tranche' ? { index: idx } : {}) };

  if (res.outcome === 'pass') {
    if (kind === 'post') {
      const signature = await signAttestation(signer, escrow, { dealId: deal.id, postId, verdict: Verdict.PostOk, checkedAt: now });
      return { ...out, verdict: 'post-ok', signature };
    }
    if (kind === 'tranche') {
      const signature = await signTranche(signer, escrow, { dealId: deal.id, postId, index: idx, checkedAt: now });
      return { ...out, verdict: 'tranche-ok', signature };
    }
    return { ...out, verdict: 'none', reasons: ['the post is still up and on terms'] };
  }
  if (res.outcome === 'fail' && kind !== 'post') {
    const signature = await signAttestation(signer, escrow, { dealId: deal.id, postId, verdict: Verdict.Fail, checkedAt: now });
    return { ...out, verdict: 'fail', signature };
  }
  return { ...out, verdict: 'none' };
}
