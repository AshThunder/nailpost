import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Contract, formatUnits } from 'ethers'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Notice, Row, Section, StatusTag } from '@/components/bits'
import { TermsCard } from '@/components/TermsCard'
import { Timeline } from '@/components/Timeline'
import {
  ERC20, REFUND_REASON, cfg, chainTime, circuitName, dealEvents, escrow, fetchProof, fmtAmount, gatewayUrl, parseProof,
  readDeal, readReceipt, reader, revertReason, tokenInfo, verifierPage, type Deal, type DealEvent, type Proof,
} from '@/lib/chain'
import { fmtDate, fmtSpan, short } from '@/lib/time'
import { useWallet } from '@/lib/wallet'

const POST_GRACE = 86400n, CLAIM_GRACE = 3n * 86400n

/** Get a signed proof from the verifier. Fetches when the page may; otherwise opens the verifier and takes a pasted proof. */
function ProofStep({ dealId, kind, post, cta, onProof }: { dealId: number; kind: 'post' | 'hold' | 'check'; post?: string; cta: string; onProof: (p: Proof) => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'manual'>('idle')
  const [note, setNote] = useState<{ tone: 'bad' | 'info' | 'ok'; text: string }>()
  const [paste, setPaste] = useState('')
  async function run() {
    setState('busy'); setNote(undefined)
    try {
      const r = await fetchProof(dealId, kind, post)
      if (r.signature) { setNote({ tone: r.verdict === 'fail' ? 'bad' : 'ok', text: r.verdict === 'fail' ? `Post failed the check: ${r.reasons?.join('; ')}` : 'Both X sources agree. Proof signed.' }); onProof({ dealId: String(r.dealId), postId: r.postId, verdict: r.verdict as Proof['verdict'], checkedAt: String(r.checkedAt), signature: r.signature }) }
      else setNote({ tone: 'info', text: r.reasons?.length ? r.reasons.join('; ') : 'No proof yet. Try again in a few minutes.' })
      setState('idle')
    } catch { setState('manual') }
  }
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-3">
        <Button onClick={run} disabled={state === 'busy' || (kind === 'post' && !post)}>{state === 'busy' ? 'Checking X…' : cta}</Button>
        {state === 'manual' && <Button variant="outline" asChild><a href={verifierPage(dealId, kind, post)} target="_blank" rel="noreferrer">Open verifier</a></Button>}
      </div>
      <AnimatePresence>
        {state === 'manual' && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="field grid gap-1.5 overflow-hidden">
            <Label htmlFor={`proof-${kind}`}>Paste the proof from the verifier page</Label>
            <p className="text-xs text-muted-foreground">This page can't reach the verifier directly. Open it, copy the proof, paste it here.</p>
            <Textarea id={`proof-${kind}`} className="num min-h-24 text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder='{"dealId":…,"signature":"0x…"}' />
            <div><Button variant="outline" onClick={() => { try { onProof(parseProof(paste, dealId)); setNote({ tone: 'ok', text: 'Proof loaded.' }) } catch (e: any) { setNote({ tone: 'bad', text: e.message }) } }}>Use this proof</Button></div>
          </motion.div>
        )}
      </AnimatePresence>
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
    </div>
  )
}

function useTx(after: () => void) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string>()
  const send = async (fn: () => Promise<any>) => {
    setBusy(true); setErr(undefined)
    try { await (await fn()).wait(); after() } catch (e) { setErr(revertReason(e)) } finally { setBusy(false) }
  }
  return { busy, err, send }
}

function Actions({ deal, now, reload }: { deal: Deal; now: bigint; reload: () => void }) {
  const w = useWallet()
  const [post, setPost] = useState('')
  const [proof, setProof] = useState<Proof>()
  const tx = useTx(() => { setProof(undefined); reload() })
  const isKol = !!w.address && w.address.toLowerCase() === deal.terms.kol.toLowerCase()
  const e = () => escrow(w.signer as any)
  const need = (fn: () => void) => () => (w.signer ? fn() : void w.connect())
  const timeoutOpen = (deal.status === 'Funded' && now > deal.terms.postBy + POST_GRACE) || (deal.status === 'Live' && now > deal.holdEnds + CLAIM_GRACE)

  let body: React.ReactNode
  if (deal.status === 'Funded' && now <= deal.terms.postBy) {
    body = isKol ? (
      <div className="grid gap-4">
        <div className="field grid gap-1.5">
          <Label htmlFor="post">Your post link</Label>
          <Input id="post" type="url" required pattern="https://(x|twitter)\.com/.+/status/\d+.*" placeholder="https://x.com/you/status/…" className="num" value={post} onChange={(ev) => { setPost(ev.target.value); setProof(undefined) }} />
          <p className="err text-xs text-destructive">Error: paste a link like https://x.com/you/status/123.</p>
        </div>
        {!proof ? <ProofStep dealId={deal.id} kind="post" post={post} cta="Check post" onProof={setProof} />
          : <><Notice tone="ok">Both X sources agree the post meets the terms. Proof signed for post {proof.postId}.</Notice>
            <div><Button disabled={tx.busy} onClick={need(() => tx.send(() => e().submitPost(deal.id, proof.postId, proof.checkedAt, proof.signature)))}>{tx.busy ? 'Submitting…' : 'Submit post and start hold'}</Button></div></>}
      </div>
    ) : (
      <p className="text-sm text-muted-foreground">Waiting for @{deal.terms.handle} to post. Accepted until {fmtDate(deal.terms.postBy)}. {!w.address && 'Connect the creator wallet to submit a post.'}</p>
    )
  } else if (deal.status === 'Funded') {
    body = <p className="text-sm text-muted-foreground">The post deadline passed. The project can take the funds back {timeoutOpen ? 'now' : `after ${fmtDate(deal.terms.postBy + POST_GRACE)}`}.</p>
  } else if (deal.status === 'Live' && now >= deal.holdEnds && !timeoutOpen) {
    body = !proof || proof.verdict !== 'hold-ok' ? (
      <div className="grid gap-3">
        <p className="text-sm">The hold window ended {fmtSpan(Number(now - deal.holdEnds))} ago. Check the post once more and release the payout. Anyone can do this.</p>
        <ProofStep dealId={deal.id} kind="hold" cta="Check post and get payout proof" onProof={setProof} />
      </div>
    ) : <div className="grid gap-3"><Notice tone="ok">The post is still up and still meets the terms. Payout proof signed.</Notice><div><Button size="lg" variant="brass" disabled={tx.busy} onClick={need(() => tx.send(() => e().claim(deal.id, proof.checkedAt, proof.signature)))}>{tx.busy ? 'Releasing…' : `Release ${fmtAmount(deal.terms.token, deal.terms.amount)} to @${deal.terms.handle}`}</Button></div></div>
  } else if (deal.status === 'Live' && !timeoutOpen) {
    body = (
      <div className="grid gap-3">
        <p className="text-sm">The post must stay up for {fmtSpan(Number(deal.holdEnds - now))} more. If it is deleted or edited out of the terms, a check now refunds the project.</p>
        {!proof || proof.verdict !== 'fail' ? <div><ProofStep dealId={deal.id} kind="check" cta="Check post now" onProof={setProof} /></div>
          : <Button variant="destructive" disabled={tx.busy} onClick={need(() => tx.send(() => e().refundOnFail(deal.id, proof.checkedAt, proof.signature)))}>{tx.busy ? 'Refunding…' : 'Refund the project'}</Button>}
      </div>
    )
  }
  if (timeoutOpen) {
    body = (
      <div className="grid gap-3">
        <p className="text-sm">{deal.status === 'Funded' ? 'No post was accepted in time.' : 'The payout was not claimed within 3 days of the hold ending.'} Anyone can return the funds to the project.</p>
        <div><Button variant="outline" disabled={tx.busy} onClick={need(() => tx.send(() => e().refundTimeout(deal.id)))}>{tx.busy ? 'Refunding…' : 'Return funds to project'}</Button></div>
      </div>
    )
  }
  if (!body) return null
  return (
    <Section title={isKol ? 'Your next step' : 'Next step'}>
      <AnimatePresence mode="wait">
        <motion.div key={`${deal.status}-${proof?.verdict ?? ''}`} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.16 }} className="grid gap-3">
          {body}
          {tx.err && <Notice tone="bad">{tx.err}</Notice>}
        </motion.div>
      </AnimatePresence>
    </Section>
  )
}

export default function DealPage({ id }: { id: number }) {
  const [deal, setDeal] = useState<Deal>()
  const [events, setEvents] = useState<DealEvent[]>([])
  const [receipt, setReceipt] = useState<string | null>(null)
  const [held, setHeld] = useState<bigint>()
  const [now, setNow] = useState(0n)
  const [err, setErr] = useState<string>()
  const load = useCallback(async () => {
    try {
      const d = await readDeal(id)
      if (d.status === 'None') { setErr(`There is no deal ${id} on this escrow.`); return }
      const [ev, t, rc, bal] = await Promise.all([dealEvents(id), chainTime(), readReceipt(d.container), new Contract(d.terms.token, ERC20, reader()).balanceOf(d.container)])
      setDeal(d); setEvents(ev); setNow(t); setReceipt(rc); setHeld(bal)
    } catch (e) { setErr(revertReason(e)) }
  }, [id])
  useEffect(() => { void load() }, [load])

  if (err) return <Notice tone="bad">{err}</Notice>
  if (!deal) return <p className="text-sm text-muted-foreground">Reading deal {id} from X Layer…</p>
  const paid = events.find((e) => e.name === 'Paid'), refunded = events.find((e) => e.name === 'Refunded')
  const t = tokenInfo(deal.terms.token)
  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground"><a href="#/" className="hover:underline">Deals</a> / #{deal.id}</p>
          <h1 className="mt-1 text-[2rem] leading-tight font-semibold tracking-[-0.02em]">{fmtAmount(deal.terms.token, deal.terms.amount)} for @{deal.terms.handle}</h1>
        </div>
        <StatusTag status={deal.status} />
      </div>

      <div className="rounded-lg border border-border bg-card px-6 py-5"><Timeline deal={deal} now={now} paidAt={paid?.time} refundedAt={refunded?.time} /></div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="grid gap-6">
          <Actions deal={deal} now={now} reload={load} />
          {paid && <Notice tone="ok">Paid {formatUnits(paid.args.net as bigint, t.decimals)} {t.symbol} to @{deal.terms.handle}. Platform fee {formatUnits(paid.args.fee as bigint, t.decimals)} {t.symbol}.</Notice>}
          {refunded && <Notice tone="info">Refunded {formatUnits(refunded.args.amount as bigint, t.decimals)} {t.symbol} to the project. {REFUND_REASON[Number(refunded.args.reason)]}.</Notice>}

          <Section title="Where the money is" aside="read from chain">
            <dl>
              <Row k="Held now" mono>{held !== undefined ? `${formatUnits(held, t.decimals)} ${t.symbol}` : '…'}</Row>
              <Row k="Container" mono>{deal.container}</Row>
              <Row k="Circuit" mono>{circuitName(deal.circuitId)}</Row>
              <Row k="Receipt page" mono><a className="underline underline-offset-2 hover:text-brass-ink" href={`${gatewayUrl(deal.circuitId)}/receipt.json`} target="_blank" rel="noreferrer">{gatewayUrl(deal.circuitId).replace('https://', '')}/receipt.json</a></Row>
              <Row k="Project" mono>{deal.funder}</Row>
              <Row k="Creator" mono>{deal.terms.kol}</Row>
              {deal.postId > 0n && <Row k="Post" mono><a className="underline underline-offset-2 hover:text-brass-ink" href={`https://x.com/${deal.terms.handle}/status/${deal.postId}`} target="_blank" rel="noreferrer">x.com/{deal.terms.handle}/status/{String(deal.postId)}</a></Row>}
            </dl>
          </Section>

          {receipt && (
            <Section title="On-chain receipt" aside="/receipt.json in the deal container">
              <pre className="num overflow-x-auto rounded-md bg-muted p-4 text-xs leading-relaxed">{JSON.stringify(JSON.parse(receipt), null, 2)}</pre>
            </Section>
          )}

          <Section title="Activity">
            <ol className="grid">
              {events.map((e) => (
                <li key={e.tx + e.name} className="grid grid-cols-[9rem_1fr_auto] gap-4 border-t border-border py-2.5 text-sm first:border-t-0">
                  <span className="num text-xs text-muted-foreground">{e.time ? fmtDate(e.time) : ''}</span>
                  <span>{{ DealCreated: 'Deal funded, container opened', PostAccepted: 'Post accepted, hold started', Paid: 'Payout released', Refunded: 'Refunded to project', ReceiptWritten: 'Receipt written to container' }[e.name] ?? e.name}</span>
                  <span className="num text-xs text-muted-foreground">{short(e.tx)}</span>
                </li>
              ))}
            </ol>
          </Section>
        </div>
        <aside className="lg:sticky lg:top-6"><TermsCard t={deal.terms} dealId={deal.id} /></aside>
      </div>
      <p className="num text-xs text-muted-foreground">Escrow {cfg.escrow}</p>
    </div>
  )
}
