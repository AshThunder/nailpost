import { useState } from 'react'
import {
  addrEq, chainTime, circuitName, claimLink, claimTrancheTx, dealEvents, demoFailProof, fetchProof, fmtAmount, gatewayUrl, isDemo, parseProof,
  platformBps, readDeal, refundOnFailTx, refundTimeoutTx, revertReason, revokeClaimTx, reopenLapsedTx, skipTo, submitPostTx, tokenBalance, verifierPage,
  REFUND_REASON, SLOT_TTL, trancheAmount, CLAIM_GRACE, POST_GRACE, type Deal, type DealEvent, type VerifierResult,
} from '@/lib/chain'
import { useWallet } from '@/lib/wallet'
import { Field, Loading, Schedule, StatusChip, slotState, useAction, useData } from '@/components/bits'
import { fmtDate, fmtDateTime, fmtSpan, short } from '@/lib/time'

function describe(e: DealEvent, d: Deal): string {
  const a = e.args as Record<string, any>
  switch (e.name) {
    case 'DealCreated': return `Funded ${fmtAmount(d.terms.token, d.terms.amount)} into its own container`
    case 'SlotClaimed': return a.preassigned ? `Pre-assigned to @${a.handle}` : `Claimed by @${a.handle}`
    case 'SlotReopened': return Number(a.reason) === 1 ? 'Claim revoked by the project; slot reopened' : 'Claim lapsed after 72h; slot reopened'
    case 'PostAccepted': return `Post ${a.postId} verified and accepted`
    case 'TranchePaid': return `${d.terms.at.length > 1 ? `Payout ${Number(a.index) + 1}` : 'Payout'}: ${fmtAmount(d.terms.token, a.net)} to the creator, ${fmtAmount(d.terms.token, a.fee)} fee`
    case 'Refunded': return `Refunded ${fmtAmount(d.terms.token, a.amount)} to the project. ${REFUND_REASON[Number(a.reason)] ?? ''}`
    case 'ReceiptWritten': return a.ok ? 'Receipt written into the container' : 'Receipt write skipped'
    default: return e.name
  }
}

export default function DealPage({ id }: { id: number }) {
  const w = useWallet()
  const { data, error } = useData(async () => {
    const d = await readDeal(id)
    const [events, now, bps, held] = await Promise.all([dealEvents(id), chainTime(), platformBps(), tokenBalance(d.terms.token, d.container)])
    return { d, events, now: Number(now), bps, held }
  }, [id])
  const [post, setPost] = useState('')
  const [proof, setProof] = useState('')
  const [check, setCheck] = useState<VerifierResult>()
  const act = useAction()

  if (error) return <div className="wrap"><p className="alert" role="alert" style={{ marginTop: 40 }}>{error}</p></div>
  if (!data) return <Loading />
  const { d, events, now, bps, held } = data
  if (d.status === 'None') return <div className="wrap main-pad"><div className="empty" style={{ marginTop: 40 }}><h2>No deal {id}</h2><p><a href="#/deals">See all deals</a>.</p></div></div>
  const t = d.terms
  const s = slotState(d)
  const isKol = addrEq(w.address, t.kol)
  const isFunder = addrEq(w.address, d.funder)
  const next = d.nextTranche
  const due = d.status === 'Live' ? Number(t.at[next]) : 0
  const tx = (label: string, f: () => Promise<unknown>) => act.run(label, async () => { try { await f(); setCheck(undefined) } catch (e) { throw new Error(revertReason(e)) } })
  const need = () => { if (!w.wallet) throw new Error('Connect a wallet first.'); return w.wallet }

  async function checkPost() {
    await act.run('Checking', async () => { const r = await fetchProof(id, 'post', post.trim()); setCheck(r) })
  }
  async function recheck(kind: 'tranche' | 'check') {
    await act.run(kind === 'tranche' ? 'Rechecking' : 'Checking', async () => {
      const r = await fetchProof(id, kind)
      setCheck(r)
      try {
        if (r.verdict === 'tranche-ok' && r.signature) await claimTrancheTx(need(), id, r.index ?? next, String(r.checkedAt), r.signature)
        else if (r.verdict === 'fail' && r.signature) await refundOnFailTx(need(), id, String(r.checkedAt), r.signature)
      } catch (e) { throw new Error(revertReason(e)) }
    })
  }
  async function usePasted() {
    await act.run('Submitting', async () => {
      const p = parseProof(proof, id)
      try {
        if (p.verdict === 'post-ok') await submitPostTx(need(), id, p.postId!, p.checkedAt, p.signature)
        else if (p.verdict === 'tranche-ok') await claimTrancheTx(need(), id, p.index ?? next, p.checkedAt, p.signature)
        else await refundOnFailTx(need(), id, p.checkedAt, p.signature)
      } catch (e) { throw new Error(revertReason(e)) }
      setProof('')
    })
  }

  let step: React.ReactNode
  if (s === 'open') {
    step = <>
      <h2>Waiting for a creator</h2>
      <p className="sub">This slot is open. Anyone with the claim link can take it with their wallet and X handle.</p>
      <div className="linkbox"><code>{claimLink(d.campaignId)}</code><a className="btn k" href={`#/c/${d.campaignId}`}>Claim page</a></div>
      {now > Number(t.postBy) + POST_GRACE && <div className="actions"><button type="button" className="btn ghost" disabled={!!act.busy} onClick={() => tx('Refunding', () => refundTimeoutTx(need(), id))}>Refund unclaimed slot</button></div>}
    </>
  } else if (s === 'claimed') {
    const left = d.open ? Number(d.claimedAt) + SLOT_TTL - now : Number(t.postBy) - now
    step = <>
      <h2>{isKol ? 'Post, then submit the link' : `Waiting for @${t.handle} to post`}</h2>
      <p className="sub">{left > 0 ? `Post due in ${fmtSpan(left)}.` : d.open ? 'The 72h claim window has passed. The slot can be reopened.' : 'The posting deadline has passed.'} The post must come from @{t.handle}.</p>
      {isKol && left > 0 && (
        <form className="stack" style={{ marginTop: 20, gap: 12 }} noValidate onSubmit={(e) => { e.preventDefault(); void checkPost() }}>
          <Field label="Link to your post on X" id="post" hint="The verifier reads it from two public sources.">
            <input id="post" name="post" className="inp mono" type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder={`https://x.com/${t.handle}/status/…`} value={post} onChange={(e) => setPost(e.target.value)} />
          </Field>
          <div className="actions" style={{ marginTop: 0 }}>
            <button type="submit" className="btn k" disabled={!!act.busy || !post.trim()}>{act.busy === 'Checking' ? 'Checking…' : 'Check my post'}</button>
            {check?.verdict === 'post-ok' && check.signature && (
              <button type="button" className="btn y" style={{ borderColor: 'var(--ink)' }} disabled={!!act.busy} onClick={() => tx('Submitting', () => submitPostTx(need(), id, check.postId!, String(check.checkedAt), check.signature!))}>Submit verified post</button>
            )}
            {!isDemo() && <a className="btn ghost" href={verifierPage(id, 'post', post.trim())} target="_blank" rel="noreferrer">Open verifier</a>}
          </div>
        </form>
      )}
      {!isKol && isFunder && d.open && left > 0 && <div className="actions"><button type="button" className="btn ghost" disabled={!!act.busy} onClick={() => tx('Revoking', () => revokeClaimTx(need(), id))}>Revoke claim</button></div>}
      {d.open && left <= 0 && <div className="actions"><button type="button" className="btn ghost" disabled={!!act.busy || !w.wallet} onClick={() => tx('Reopening', () => reopenLapsedTx(need(), id))}>Reopen slot</button></div>}
      {!d.open && now > Number(t.postBy) + POST_GRACE && <div className="actions"><button type="button" className="btn ghost" disabled={!!act.busy} onClick={() => tx('Refunding', () => refundTimeoutTx(need(), id))}>Refund (no post)</button></div>}
      {isDemo() && isFunder && <p className="hint" style={{ marginTop: 16 }}>Viewing as the project. Switch to Creator in the demo bar to act as the creator.</p>}
    </>
  } else if (s === 'live') {
    const ready = now >= due
    const late = now > due + CLAIM_GRACE
    step = <>
      <h2>{ready ? (t.at.length > 1 ? `Payout ${next + 1} is due` : 'Payout is due') : 'Post is live'}</h2>
      <p className="sub">{ready
        ? `A fresh check confirms the post is still up, then ${fmtAmount(t.token, trancheAmount(t, next) - (trancheAmount(t, next) * bps) / 10000n)} goes to @${t.handle}. Anyone can send it.${late ? '' : ` Unclaimed for 3 days after ${fmtDate(due)}, the rest returns to the project.`}`
        : `${t.at.length > 1 ? `Payout ${next + 1}` : 'The payout'} is released after a check on or after ${fmtDate(due)} (in ${fmtSpan(due - now)}).`}</p>
      <div className="actions">
        {ready && !late && <button type="button" className="btn k lg" disabled={!!act.busy} onClick={() => void recheck('tranche')}>{act.busy === 'Rechecking' ? 'Rechecking…' : 'Recheck and release'}</button>}
        {late && <button type="button" className="btn cor lg" disabled={!!act.busy} onClick={() => tx('Refunding', () => refundTimeoutTx(need(), id))}>Refund the unreleased amount</button>}
        {!ready && <button type="button" className="btn ghost" disabled={!!act.busy} onClick={() => void recheck('check')}>{act.busy === 'Checking' ? 'Checking…' : 'Check the post now'}</button>}
        {isDemo() && !ready && <button type="button" className="btn y" style={{ borderColor: 'var(--ink)' }} onClick={() => skipTo(due + 60)}>Demo: skip to {fmtDate(due)}</button>}
        {isDemo() && <button type="button" className="btn ghost" disabled={!!act.busy} onClick={() => act.run('Failing', async () => { const r = await demoFailProof(id); setCheck(r); await refundOnFailTx(need(), id, String(r.checkedAt), r.signature!) })}>Demo: the post gets deleted</button>}
      </div>
    </>
  } else {
    step = <>
      <h2>{d.status === 'Paid' ? `Paid to @${t.handle}` : 'Refunded to the project'}</h2>
      <p className="sub">{d.status === 'Paid' ? `${fmtAmount(t.token, d.released)} released in ${t.at.length} payout${t.at.length > 1 ? 's' : ''}, less ${Number(bps) / 100}% each.` : `${fmtAmount(t.token, t.amount - d.released)} returned, no fee.${d.released > 0n ? ` ${fmtAmount(t.token, d.released)} paid earlier stays with the creator.` : ''}`}</p>
      <div className="actions"><a className="btn k lg" href={`#/r/${id}`}>View receipt</a></div>
    </>
  }

  return (
    <>
      <section className="page-top">
        <div className="wrap">
          <p className="kicker"><a href="#/deals">Deals</a><span aria-hidden="true">/</span><a href={`#/campaign/${d.campaignId}`}>Campaign {d.campaignId}</a><span aria-hidden="true">/</span><span>Deal {id}</span></p>
          <h1 className="md">{t.handle ? `@${t.handle}` : `Open slot`}</h1>
          <div className="stats">
            <div><strong>{fmtAmount(t.token, t.amount)}</strong>Deal amount</div>
            <div><strong>{fmtAmount(t.token, held)}</strong>In its container</div>
            <div><strong>{fmtAmount(t.token, d.released)}</strong>Released</div>
            <div><strong><StatusChip d={d} /></strong>Status</div>
          </div>
        </div>
      </section>
      <div className="wrap main-pad">
        <div className="grid2 lift">
          <div className="stack">
            <div className="card" aria-live="polite">
              {step}
              {check && (check.verdict === 'none' || check.reasons?.length) ? (
                <p className={`alert ${check.verdict === 'post-ok' || check.verdict === 'tranche-ok' ? 'ok' : ''}`} style={{ marginTop: 16 }}>
                  {check.verdict === 'post-ok' ? 'Post verified. Submit it to start the deal.' : check.verdict === 'none' ? 'No proof issued: ' : ''}{check.reasons?.join('; ')}
                </p>
              ) : check?.verdict === 'post-ok' ? <p className="alert ok" style={{ marginTop: 16 }}>Post verified on both sources. Submit it to start the deal.</p> : null}
              {act.error && <p className="alert" role="alert" style={{ marginTop: 16 }}>{act.error}</p>}
              {!isDemo() && (s === 'claimed' || s === 'live') && (
                <details style={{ marginTop: 20 }}>
                  <summary>Paste a proof from the verifier tab</summary>
                  <div className="stack" style={{ gap: 10, marginTop: 12 }}>
                    <label htmlFor="proof" className="sr">Proof JSON</label>
                    <textarea id="proof" name="proof" className="inp mono" autoComplete="off" spellCheck={false} value={proof} onChange={(e) => setProof(e.target.value)} placeholder='{"dealId": …}' />
                    <button type="button" className="btn k" disabled={!proof.trim() || !!act.busy} onClick={() => void usePasted()}>Use proof</button>
                  </div>
                </details>
              )}
            </div>
            <div className="card">
              <h2>Activity</h2>
              <ul className="feed">{[...events].reverse().map((e, i) => <li key={i}><span>{describe(e, d)}</span>{e.time ? <time>{fmtDateTime(e.time)}</time> : <span />}</li>)}</ul>
            </div>
          </div>
          <div className="side">
            <div className="card">
              <h3>{t.at.length > 1 ? 'Payouts (in stages)' : 'Payout'}</h3>
              <Schedule d={d} bps={bps} />
            </div>
            <div className="card ink">
              <h3>The post must</h3>
              <dl className="kv">
                <div><dt>Come from</dt><dd>{t.handle ? '@' + t.handle : 'the claimed handle'}</dd></div>
                {t.link && <div><dt>Include link</dt><dd>{t.link}</dd></div>}
                {t.tag && <div><dt>Include</dt><dd>{t.tag}</dd></div>}
                {t.text && <div><dt>Say</dt><dd>“{t.text}”</dd></div>}
                <div><dt>Be verified by</dt><dd>{fmtDate(t.postBy)}</dd></div>
              </dl>
            </div>
            <div className="card">
              <h3>On X Layer</h3>
              <dl className="kv">
                <div><dt>Container</dt><dd>{short(d.container)}</dd></div>
                <div><dt>Circuit</dt><dd>{circuitName(d.circuitId)}</dd></div>
                <div><dt>Project</dt><dd>{short(d.funder)}</dd></div>
                {t.handle && <div><dt>Creator wallet</dt><dd>{short(t.kol)}</dd></div>}
              </dl>
              {gatewayUrl(d.circuitId) && <p className="hint"><a href={gatewayUrl(d.circuitId) + '/receipt.json'} target="_blank" rel="noreferrer">Open receipt on TapeKit</a></p>}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
