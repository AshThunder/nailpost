import { checkPost, parsePostId } from './x.js';
import { Verdict, chainNow, readDeal, signAttestation } from './chain.js';

/**
 * kind: 'post' (start the hold window), 'hold' (pay after the window), 'check' (look for a break during the window).
 * Returns { verdict, signature?, checkedAt, reasons, sources }. Signs only when both X sources agree.
 */
export async function attest({ escrow, provider, signer }, { dealId, post, kind }, fetchImpl) {
  const deal = await readDeal(escrow, dealId);
  const now = await chainNow(provider);
  const base = { dealId: deal.id, kind, checkedAt: now, deal: { status: deal.status, holdEnds: deal.holdEnds } };

  if (kind === 'post') {
    if (deal.status !== 'Funded') return { ...base, verdict: 'none', reasons: [`deal is ${deal.status}`] };
  } else if (deal.status !== 'Live') {
    return { ...base, verdict: 'none', reasons: [`deal is ${deal.status}`] };
  }
  const postId = kind === 'post' ? parsePostId(post) : deal.postId;
  if (kind === 'post' && now > deal.terms.postBy) return { ...base, postId, verdict: 'none', reasons: ['post deadline passed'] };

  const res = await checkPost(postId, deal.terms, fetchImpl);
  const out = { ...base, postId, outcome: res.outcome, reasons: res.reasons, sources: res.sources };

  let verdict = null;
  if (res.outcome === 'pass') {
    if (kind === 'post') verdict = Verdict.PostOk;
    else if (kind === 'hold') {
      if (now < deal.holdEnds) return { ...out, verdict: 'none', reasons: [`hold window ends at ${deal.holdEnds}`] };
      verdict = Verdict.HoldOk;
    }
  } else if (res.outcome === 'fail' && kind !== 'post' && now < deal.holdEnds) {
    verdict = Verdict.Fail;
  }
  if (!verdict) return { ...out, verdict: 'none' };
  const signature = await signAttestation(signer, escrow, { dealId: deal.id, postId, verdict, checkedAt: now });
  return { ...out, verdict: ['', 'post-ok', 'hold-ok', 'fail'][verdict], signature };
}
