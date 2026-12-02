import { useState } from 'react'
import { addrEq, campaignTitle, chainTime, claimSlotTx, fmtAmount, isDemo, platformBps, readCampaign, revertReason, trancheAmount, SLOT_TTL } from '@/lib/chain'
import { useWallet } from '@/lib/wallet'
import { Check, Field, Loading, slotState, useAction, useData } from '@/components/bits'
import { fmtDate } from '@/lib/time'

export default function ClaimPage({ id }: { id: number }) {
  const w = useWallet()
  const { data, error } = useData(async () => ({ c: await readCampaign(id), now: Number(await chainTime()), bps: await platformBps() }), [id])
  const [handle, setHandle] = useState('')
  const [touched, setTouched] = useState(false)
  const act = useAction()
  if (error) return <div className="wrap"><p className="alert" role="alert" style={{ marginTop: 40 }}>{error}</p></div>
  if (!data) return <Loading />
  const { c, now, bps } = data
  if (!c) return <div className="wrap main-pad"><div className="empty" style={{ marginTop: 40 }}><h2>This claim link has no campaign</h2><p>Check the link with the project that sent it.</p></div></div>
  const h = handle.trim().replace(/^@/, '').toLowerCase()
  const hErr = !/^[a-z0-9_]{1,15}$/.test(h) ? 'Enter your X handle: 1 to 15 letters, numbers or _.' : undefined
  const open = c.deals.filter((d) => slotState(d) === 'open' || (slotState(d) === 'claimed' && d.open && now > Number(d.claimedAt) + SLOT_TTL))
  const held = c.deals.find((d) => addrEq(d.terms.kol, w.address) && d.status !== 'Refunded')
  const t = c.terms
  const per = t.amount
  const deadlinePassed = now > Number(t.postBy)
  const isProject = addrEq(w.address, c.funder)

  async function claim() {
    setTouched(true)
    if (hErr || !open.length) return
    if (!w.wallet) { await w.connect(); return }
    await act.run('Claiming', async () => {
      try { await claimSlotTx(w.wallet!, open[0].id, h); location.hash = `#/d/${open[0].id}` } catch (e) { throw new Error(revertReason(e)) }
    })
  }

  return (
    <>
      <section className="page-top">
        <div className="wrap">
          <p className="kicker"><span>Claim link</span><span aria-hidden="true">/</span><span>Campaign {id}</span></p>
          <h1 className="md">{campaignTitle(c)}</h1>
          <p>Get paid {fmtAmount(t.token, per - (per * bps) / 10000n)} for one post on X that meets the terms and stays up. The money is already locked on X Layer.</p>
          <div className="stats">
            <div><strong>{open.length} of {c.deals.length}</strong>Slots open</div>
            <div><strong>{fmtDate(t.postBy)}</strong>Post verified by</div>
            <div><strong>{t.at.length === 1 ? fmtDate(t.at[0]) : `${t.at.length} payouts`}</strong>{t.at.length === 1 ? 'Paid after a check on' : `from ${fmtDate(t.at[0])}`}</div>
          </div>
        </div>
      </section>
      <div className="wrap main-pad">
        <div className="grid2 lift">
          <form className="card" noValidate onSubmit={(e) => { e.preventDefault(); void claim() }}>
            <h2>Take a slot</h2>
            <p className="sub">Claiming binds your wallet and handle to one slot. No money moves until your post is verified.</p>
            {held ? (
              <div className="stack" style={{ marginTop: 24 }}>
                <p className="alert ok">You already hold slot {c.deals.indexOf(held) + 1} in this campaign as @{held.terms.handle}.</p>
                <a className="btn k lg" href={`#/d/${held.id}`}>Go to your deal</a>
              </div>
            ) : (
              <div className="fields">
                <Field label="Wallet" id="wallet" hint={isDemo() ? 'Demo wallet. Nothing is signed.' : 'Payouts go to this wallet.'}>
                  <input id="wallet" name="wallet" className="inp mono" readOnly value={w.address ?? 'Not connected'} autoComplete="off" />
                </Field>
                <Field label="Your X handle" id="handle" error={touched ? hErr : undefined} hint="Your post must come from this account.">
                  <input id="handle" name="handle" className="inp mono" autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder="@yourhandle…" aria-invalid={touched && !!hErr} value={handle} onChange={(e) => setHandle(e.target.value)} />
                </Field>
                {isDemo() && isProject && (
                  <p className="alert ok">You are viewing as the project. <button type="button" className="rb" style={{ marginLeft: 8 }} onClick={() => w.setRole?.('creator')}>Switch to Creator</button></p>
                )}
                <button type="submit" className="btn k lg full" disabled={!!act.busy || !open.length || deadlinePassed}>
                  {act.busy ? 'Claiming…' : deadlinePassed ? 'Posting deadline passed' : !open.length ? 'All slots are taken' : !w.wallet ? 'Connect wallet to claim' : 'Claim a slot'}
                </button>
                {act.error && <p className="alert" role="alert">{act.error}</p>}
              </div>
            )}
          </form>
          <div className="side">
            <div className="card ink">
              <h3>What your post needs</h3>
              <div className="steps">
                <div className="step done"><span className="d"><Check /></span><div><b>Posted from your handle</b><span>The verifier checks the author matches.</span></div></div>
                {t.link && <div className="step done"><span className="d"><Check /></span><div><b>Includes {t.link}</b><span>As a link or in the text.</span></div></div>}
                {t.tag && <div className="step done"><span className="d"><Check /></span><div><b>Includes {t.tag}</b><span>Exact tag or mention.</span></div></div>}
                {t.text && <div className="step done"><span className="d"><Check /></span><div><b>Says “{t.text}”</b><span>Exact text, any case.</span></div></div>}
                <div className="step done"><span className="d"><Check /></span><div><b>Stays up</b><span>{t.at.length === 1 ? `Checked again on ${fmtDate(t.at[0])} before payout.` : `Checked before each of ${t.at.length} payouts.`}</span></div></div>
              </div>
            </div>
            <div className="card">
              <h3>Payout</h3>
              <dl className="kv">
                {t.at.map((a, i) => { const g = trancheAmount(t, i); return <div key={i}><dt>{t.at.length > 1 ? `Payout ${i + 1}, ${fmtDate(a)}` : `After ${fmtDate(a)}`}</dt><dd>{fmtAmount(t.token, g - (g * bps) / 10000n)}</dd></div> })}
                <div><dt>Platform fee</dt><dd>{Number(bps) / 100}% of each payout</dd></div>
              </dl>
              <p className="hint">Post within 72 hours of claiming or the slot reopens for someone else.</p>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
