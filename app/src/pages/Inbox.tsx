import { addrEq, campaignTitle, chainTime, fmtAmount, groupCampaigns, isDemo, listDeals, platformBps, trancheAmount, CLAIM_GRACE, SLOT_TTL, type Deal } from '@/lib/chain'
import { useWallet } from '@/lib/wallet'
import { Loading, StatusChip, slotState, useData } from '@/components/bits'
import { fmtDate, fmtSpan } from '@/lib/time'

type Task = { d: Deal; cls: string; title: string; note: string; cta: string }

export default function Inbox() {
  const w = useWallet()
  const { data, error } = useData(async () => ({ deals: await listDeals(), now: Number(await chainTime()), bps: await platformBps() }), [])
  if (error) return <div className="wrap"><p className="alert" role="alert" style={{ marginTop: 40 }}>{error}</p></div>
  if (!data) return <Loading />
  const { deals, now, bps } = data
  const mine = deals.filter((d) => addrEq(d.terms.kol, w.address) || (d.status !== 'Funded' && d.terms.kol && addrEq(d.terms.kol, w.address)))
  const net = (d: Deal, i: number) => { const g = trancheAmount(d.terms, i); return fmtAmount(d.terms.token, g - (g * bps) / 10000n) }
  const tasks: Task[] = mine.map((d) => {
    const s = slotState(d)
    if (s === 'claimed') {
      const left = (d.open ? Number(d.claimedAt) + SLOT_TTL : Number(d.terms.postBy)) - now
      return { d, cls: left > 0 ? 'due' : 'bad', title: left > 0 ? `Post for ${fmtAmount(d.terms.token, d.terms.amount)}` : 'Claim lapsed', note: left > 0 ? `Due in ${fmtSpan(left)} from @${d.terms.handle}. Then submit the link.` : 'No accepted post within 72h.', cta: left > 0 ? 'Submit post' : 'Open' }
    }
    if (s === 'live') {
      const at = Number(d.terms.at[d.nextTranche])
      const ready = now >= at && now <= at + CLAIM_GRACE
      return { d, cls: ready ? 'due' : 'wait', title: ready ? `${net(d, d.nextTranche)} ready to release` : 'Post is live', note: ready ? `Recheck and release before ${fmtDate(at + CLAIM_GRACE)}.` : `Next payout ${net(d, d.nextTranche)} after ${fmtDate(at)}. Keep the post up.`, cta: ready ? 'Release payout' : 'Open' }
    }
    if (s === 'paid') return { d, cls: 'done', title: `Paid ${fmtAmount(d.terms.token, d.released - (d.released * bps) / 10000n)}`, note: 'All payouts released.', cta: 'Receipt' }
    return { d, cls: 'bad', title: 'Refunded to the project', note: d.released > 0n ? 'Payouts already released stay yours.' : 'The post was not accepted or did not stay up.', cta: 'Open' }
  })
  const order = { due: 0, bad: 1, wait: 2, done: 3 } as Record<string, number>
  tasks.sort((a, b) => order[a.cls] - order[b.cls])
  const openCampaigns = groupCampaigns(deals).filter((c) => c.deals.some((d) => slotState(d) === 'open') && now <= Number(c.terms.postBy) && !c.deals.some((d) => addrEq(d.terms.kol, w.address)))

  return (
    <>
      <section className="page-top field-bg">
        <div className="wrap">
          <div className="field-copy">
          <h1 className="md">Creator inbox</h1>
          <p>Your slots, what is due, and campaigns with open slots.{isDemo() && w.role !== 'creator' ? ' You are viewing as the project; switch to Creator in the demo bar.' : ''}</p>
        
          </div>
        </div>
      </section>
      <div className="wrap main-pad">
        <div className="grid2 lift">
          <div className="stack">
            {tasks.length === 0 ? (
              <div className="empty"><h2>No slots yet</h2><p>Claim an open slot from a campaign link to see it here.</p></div>
            ) : (
              <div className="inbox">
                {tasks.map((x) => (
                  <div key={x.d.id} className={`task ${x.cls}`}>
                    <div>
                      <p className="mono" style={{ fontSize: 13, color: 'var(--mute)', marginTop: 0 }}>Deal {x.d.id} · campaign {x.d.campaignId} · <StatusChip d={x.d} /></p>
                      <h3 style={{ marginTop: 6 }}>{x.title}</h3>
                      <p>{x.note}</p>
                    </div>
                    <a className={`btn ${x.cls === 'due' ? 'k' : 'ghost'}`} href={x.cta === 'Receipt' ? `#/r/${x.d.id}` : `#/d/${x.d.id}`}>{x.cta}</a>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="side">
            <div className="card yel">
              <h2>Open slots</h2>
              <p className="sub">Take one slot per campaign with your wallet and X handle.</p>
              <div className="stack" style={{ gap: 12, marginTop: 16 }}>
                {openCampaigns.length === 0 && <p className="hint">No open slots right now.</p>}
                {openCampaigns.map((c) => (
                  <a key={c.id} href={`#/c/${c.id}`} className="task wait" style={{ background: '#fff' }}>
                    <div><h3>{campaignTitle(c)}</h3><p>{c.deals.filter((d) => slotState(d) === 'open').length} open · {fmtAmount(c.token, c.deals[0].terms.amount)} each · post by {fmtDate(c.terms.postBy)}</p></div>
                    <span className="btn k sm">Claim</span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
