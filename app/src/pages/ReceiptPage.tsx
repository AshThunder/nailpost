import { circuitName, dealEvents, fmtAmount, platformBps, readDeal, readReceipt, REFUND_REASON, trancheAmount } from '@/lib/chain'
import { Loading, useData } from '@/components/bits'
import { fmtDateTime, short } from '@/lib/time'

export default function ReceiptPage({ id }: { id: number }) {
  const { data, error } = useData(async () => {
    const d = await readDeal(id)
    const [raw, events, bps] = await Promise.all([readReceipt(d.container), dealEvents(id), platformBps()])
    return { d, raw, events, bps }
  }, [id])
  if (error) return <div className="wrap"><p className="alert" role="alert" style={{ marginTop: 40 }}>{error}</p></div>
  if (!data) return <Loading />
  const { d, raw, events, bps } = data
  const t = d.terms
  const paid = events.filter((e) => e.name === 'TranchePaid')
  const refund = events.find((e) => e.name === 'Refunded')
  const settled = d.status === 'Paid' || d.status === 'Refunded'
  const net = paid.reduce((s, e) => s + (e.args.net as bigint), 0n)
  const fees = paid.reduce((s, e) => s + (e.args.fee as bigint), 0n)
  const kind = d.status === 'Paid' ? 'paid' : d.status === 'Refunded' ? 'refunded' : 'partial'
  return (
    <div className="rcpt-stage field-bg">
      <div className="wrap">
        <article className="rcpt" aria-labelledby="rt">
          <div className="tagline"><span>On-chain receipt · deal {id}</span><span className={`stamp ${kind}`}>{kind === 'paid' ? 'PAID' : kind === 'refunded' ? 'REFUNDED' : 'IN PROGRESS'}</span></div>
          <h1 id="rt" style={{ marginTop: 16 }}>{t.handle ? `@${t.handle}` : 'Open slot'}</h1>
          <div className="tear" />
          <dl>
            <div><dt>Deal amount</dt><dd>{fmtAmount(t.token, t.amount)}</dd></div>
            {t.at.map((_, i) => {
              const e = paid.find((p) => Number(p.args.index) === i)
              const g = trancheAmount(t, i)
              return <div key={i}><dt>{t.at.length > 1 ? `Payout ${i + 1}` : 'Payout'}{e?.time ? `, ${fmtDateTime(e.time)}` : ''}</dt><dd>{e ? fmtAmount(t.token, e.args.net as bigint) : d.status === 'Refunded' ? 'refunded' : `${fmtAmount(t.token, g - (g * bps) / 10000n)} pending`}</dd></div>
            })}
            <div><dt>Platform fee ({Number(bps) / 100}% per payout)</dt><dd>{fmtAmount(t.token, fees)}</dd></div>
            {refund && <div><dt>Refunded to project</dt><dd>{fmtAmount(t.token, refund.args.amount as bigint)}</dd></div>}
            {refund && <div><dt>Reason</dt><dd>{REFUND_REASON[Number(refund.args.reason)]}</dd></div>}
          </dl>
          <div className="tear" />
          <p className="tagline"><span>To the creator</span></p>
          <p className="big">{fmtAmount(t.token, net)}</p>
          <div className="tear" />
          <dl>
            <div><dt>Post</dt><dd>{d.postId > 0n ? d.postId.toString() : 'none'}</dd></div>
            <div><dt>Creator wallet</dt><dd>{t.handle ? short(t.kol) : '-'}</dd></div>
            <div><dt>Project</dt><dd>{short(d.funder)}</dd></div>
            <div><dt>Container</dt><dd>{circuitName(d.circuitId)}</dd></div>
          </dl>
          <div className="tear" />
          <p className="tagline" style={{ marginBottom: 8 }}><span>{settled ? '/receipt.json in the container' : 'Final receipt is written when the deal settles'}</span></p>
          {raw ? <pre>{JSON.stringify(JSON.parse(raw), null, 1)}</pre> : <p className="hint">No receipt file yet.</p>}
          <div className="actions"><a className="btn k" href={`#/d/${id}`}>Back to the deal</a><button type="button" className="btn ghost" onClick={() => print()}>Print</button></div>
        </article>
      </div>
    </div>
  )
}
