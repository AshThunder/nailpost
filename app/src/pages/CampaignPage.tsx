import { useState } from 'react'
import { addrEq, campaignTitle, claimLink, fmtAmount, isDemo, readCampaign, reopenLapsedTx, revertReason, revokeClaimTx, chainTime, SLOT_TTL, platformBps } from '@/lib/chain'
import { useWallet } from '@/lib/wallet'
import { Loading, StatusChip, slotState, useAction, useData, Schedule } from '@/components/bits'
import { fmtDate, fmtSpan } from '@/lib/time'

export default function CampaignPage({ id }: { id: number }) {
  const w = useWallet()
  const { data, error } = useData(async () => ({ c: await readCampaign(id), now: Number(await chainTime()), bps: await platformBps() }), [id])
  const act = useAction()
  const [copied, setCopied] = useState(false)
  if (error) return <div className="wrap"><p className="alert" role="alert" style={{ marginTop: 40 }}>{error}</p></div>
  if (!data) return <Loading />
  const { c, now, bps } = data
  if (!c) return <div className="wrap main-pad"><div className="empty" style={{ marginTop: 40 }}><h2>No campaign {id}</h2><p>It may not exist yet. <a href="#/deals">See all deals</a>.</p></div></div>
  const mine = addrEq(w.address, c.funder)
  const counts = c.deals.reduce((m, d) => ({ ...m, [slotState(d)]: (m[slotState(d)] || 0) + 1 }), {} as Record<string, number>)
  const released = c.deals.reduce((s, d) => s + d.released, 0n)
  const refunded = c.deals.filter((d) => d.status === 'Refunded').reduce((s, d) => s + d.terms.amount - d.released, 0n)
  const link = claimLink(id)
  const t = c.terms

  return (
    <>
      <section className="page-top">
        <div className="wrap">
          <p className="kicker"><a href="#/deals">Deals</a><span aria-hidden="true">/</span><span>Campaign {id}</span></p>
          <h1 className="md">{campaignTitle(c)}</h1>
          <div className="stats">
            <div><strong>{fmtAmount(c.token, c.total)}</strong>Locked in {c.deals.length} containers</div>
            <div><strong>{c.deals.length - (counts.open || 0)} / {c.deals.length}</strong>Slots taken</div>
            <div><strong>{fmtAmount(c.token, released)}</strong>Released</div>
            <div><strong>{fmtAmount(c.token, refunded)}</strong>Refunded</div>
          </div>
        </div>
      </section>
      <div className="wrap main-pad">
        <div className="grid2 lift">
          <div className="card">
            <h2>Slots</h2>
            <p className="sub">One deal per creator. Open slots are taken through the claim link.</p>
            <div className="slots">
              {c.deals.map((d, i) => {
                const s = slotState(d)
                const left = Number(d.claimedAt) + SLOT_TTL - now
                return (
                  <div key={d.id} className={`slot ${s}`}>
                    <span className="n">Slot {i + 1} · deal {d.id}</span>
                    <span className="h">{s === 'open' ? 'Unclaimed' : '@' + d.terms.handle}</span>
                    <StatusChip d={d} />
                    <span className="m">
                      {s === 'open' ? `${fmtAmount(d.terms.token, d.terms.amount)} waiting` :
                        s === 'claimed' ? (d.open ? (left > 0 ? `Post due in ${fmtSpan(left)}` : 'Claim lapsed') : 'Pre-assigned, post due') :
                        s === 'live' ? `${fmtAmount(d.terms.token, d.released)} of ${fmtAmount(d.terms.token, d.terms.amount)} released` :
                        s === 'paid' ? `${fmtAmount(d.terms.token, d.released)} released` : 'Unreleased amount returned'}
                    </span>
                    <div className="actions" style={{ marginTop: 4 }}>
                      <a className="btn ghost sm" href={`#/d/${d.id}`} aria-label={`View deal ${d.id}`}>View deal</a>
                      {mine && s === 'claimed' && d.open && left > 0 && (
                        <button type="button" className="btn ghost sm" disabled={!!act.busy} onClick={() => act.run('revoke' + d.id, async () => { try { await revokeClaimTx(w.wallet!, d.id) } catch (e) { throw new Error(revertReason(e)) } })}>Revoke</button>
                      )}
                      {s === 'claimed' && d.open && left <= 0 && w.wallet && (
                        <button type="button" className="btn ghost sm" disabled={!!act.busy} onClick={() => act.run('reopen' + d.id, async () => { try { await reopenLapsedTx(w.wallet!, d.id) } catch (e) { throw new Error(revertReason(e)) } })}>Reopen</button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            {act.error && <p className="alert" role="alert" style={{ marginTop: 16 }}>{act.error}</p>}
          </div>
          <div className="side">
            <div className="card yel">
              <h2>Claim link</h2>
              <p className="sub">Creators connect a wallet, enter their X handle and take one open slot. One per wallet and per handle. A claim with no accepted post in 72h reopens.</p>
              <div className="linkbox">
                <code>{link}</code>
                <button type="button" className="btn k" onClick={() => { navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600) }).catch(() => {}) }}>{copied ? 'Copied' : 'Copy link'}</button>
              </div>
              <span className="sr" aria-live="polite">{copied ? 'Link copied' : ''}</span>
              <div className="actions"><a className="btn ghost sm" href={`#/c/${id}`}>Open claim page</a></div>
            </div>
            <div className="card">
              <h3>Every post must</h3>
              <dl className="kv">
                <div><dt>Come from</dt><dd>the claimed @handle</dd></div>
                {t.link && <div><dt>Include link</dt><dd>{t.link}</dd></div>}
                {t.tag && <div><dt>Include</dt><dd>{t.tag}</dd></div>}
                {t.text && <div><dt>Say</dt><dd>“{t.text}”</dd></div>}
                <div><dt>Be verified by</dt><dd>{fmtDate(t.postBy)}</dd></div>
              </dl>
              <h3 style={{ marginTop: 24 }}>Payout per creator</h3>
              <Schedule d={{ ...c.deals[0], nextTranche: 0, status: 'Funded' }} bps={bps} />
            </div>
            {isDemo() && !mine && <p className="hint">You are viewing as the creator. Switch to Project in the demo bar to manage slots.</p>}
          </div>
        </div>
      </div>
    </>
  )
}
