import { addrEq, campaignTitle, fmtAmount, groupCampaigns, isDemo, listDeals } from '@/lib/chain'
import { useWallet } from '@/lib/wallet'
import { Loading, StatusChip, slotState, useData } from '@/components/bits'

export default function Deals() {
  const w = useWallet()
  const { data, error } = useData(listDeals, [])
  if (error) return <div className="wrap"><p className="alert" role="alert" style={{ marginTop: 40 }}>{error}</p></div>
  if (!data) return <Loading />
  const campaigns = groupCampaigns(data)
  const mine = (f: string) => addrEq(f, w.address)
  return (
    <>
      <section className="page-top field-bg">
        <div className="wrap">
          <div className="field-copy">
          <h1 className="md">Deals</h1>
          <p>Every campaign and every creator slot. Each row is one deal with its own container on X Layer.</p>
        
          </div>
        </div>
      </section>
      <div className="wrap main-pad">
        <div className="stack lift">
          {campaigns.length === 0 && <div className="empty"><h2>No campaigns yet</h2><p>Start one in the campaign chat.</p><div className="actions"><a className="btn k" href="#/new">Start a campaign</a></div></div>}
          <div className="grid3">
            {campaigns.map((c) => {
              const taken = c.deals.filter((d) => slotState(d) !== 'open').length
              const done = c.deals.filter((d) => d.status === 'Paid' || d.status === 'Refunded').length
              return (
                <a key={c.id} href={`#/campaign/${c.id}`} className={`card ${mine(c.funder) ? 'blu' : 'ink'}`} style={{ display: 'grid', gap: 12 }}>
                  <span className="mono" style={{ fontSize: 13 }}>Campaign {c.id}{mine(c.funder) && isDemo() ? ' · yours' : ''}</span>
                  <h2>{campaignTitle(c)}</h2>
                  <p className="sub">{c.deals.length} slots · {fmtAmount(c.token, c.total)} · {taken} taken · {done} settled</p>
                </a>
              )
            })}
          </div>
          <div className="card">
            <h2>All deals</h2>
            <div className="scroll-x">
              <div className="tscroll" role="region" aria-label="Deals table" tabIndex={0}><table className="table" style={{ marginTop: 16 }}>
                <thead><tr><th scope="col">Deal</th><th scope="col">Campaign</th><th scope="col">Creator</th><th scope="col">Status</th><th scope="col" className="num">Amount</th><th scope="col" className="num">Released</th></tr></thead>
                <tbody>
                  {data.map((d) => (
                    <tr key={d.id}>
                      <td><a className="rowlink" href={`#/d/${d.id}`}>Deal {d.id}</a></td>
                      <td><a href={`#/campaign/${d.campaignId}`}>#{d.campaignId}</a></td>
                      <td>{d.terms.handle ? '@' + d.terms.handle : <span style={{ color: 'var(--mute)' }}>open</span>}</td>
                      <td><StatusChip d={d} /></td>
                      <td className="num">{fmtAmount(d.terms.token, d.terms.amount)}</td>
                      <td className="num">{fmtAmount(d.terms.token, d.released)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
