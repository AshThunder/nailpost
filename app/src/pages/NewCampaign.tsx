import { useEffect, useMemo, useRef, useState } from 'react'
import { regexParse, validateDraft, schedule, defaultDraft, type Draft, type Span } from '@/lib/parse.js'
import { approveToken, chainTime, createDealTx, fmtAmount, formatEther, isDemo, parseUnits, platformBps, revertReason, setupFee, tokenAddr, tokenAllowance, cfg, ZERO, type Terms } from '@/lib/chain'
import { useWallet } from '@/lib/wallet'
import { Check, Field, useAction } from '@/components/bits'
import { fmtDate } from '@/lib/time'

const EXAMPLES = [
  '$500 for 10 creators over a month, post is for X Layer TapeOut, must contain #TapeOut and web3.okx.com/xlayer',
  '80 USDT each for 4 creators, keep it up 2 weeks, mention @XLayerOfficial',
  '$1,200 for 3 creators over 3 months, paid in stages, link okx.com/web3',
]
const SPLITS: { label: string; bps: number[] }[] = [{ label: '50 / 30 / 20', bps: [5000, 3000, 2000] }, { label: '60 / 40', bps: [6000, 4000] }, { label: '34 / 33 / 33', bps: [3400, 3300, 3300] }]
type Parsed = { draft: Draft; spans: Span[]; source: 'gemini' | 'fallback'; reason?: string }

async function parse(text: string): Promise<Parsed> {
  try {
    const r = await fetch('/api/parse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(9000) })
    if (!r.ok) throw new Error(String(r.status))
    const j = await r.json()
    if (!j?.draft) throw new Error('bad response')
    // Re-validate on this side too; the server's word is not enough.
    return { draft: { ...defaultDraft(), ...j.draft }, spans: Array.isArray(j.spans) ? j.spans : regexParse(text).spans, source: j.source === 'gemini' ? 'gemini' : 'fallback', reason: j.reason }
  } catch {
    const l = regexParse(text)
    return { ...l, source: 'fallback', reason: 'offline' }
  }
}

function Sentence({ text, spans }: { text: string; spans: Span[] }) {
  const out: React.ReactNode[] = []
  let at = 0
  spans.forEach((s, i) => {
    if (s.start > at) out.push(text.slice(at, s.start))
    out.push(<span key={i} className={`tk ${s.kind}`}>{text.slice(s.start, s.end)}</span>)
    at = s.end
  })
  out.push(text.slice(at))
  return <>{out}</>
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v))
const shown = (n: number) => (Number.isFinite(n) && n !== 0 ? String(n) : '')

export default function NewCampaign() {
  const w = useWallet()
  const [text, setText] = useState('')
  const [parsed, setParsed] = useState<Parsed>()
  const [sentence, setSentence] = useState('')
  const [d, setD] = useState<Draft>()
  const [name, setName] = useState('')
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  const [fee1, setFee] = useState<bigint>()
  const [bps, setBps] = useState(250n)
  const [progress, setProgress] = useState<{ label: string; state: string }[]>([])
  const [touched, setTouched] = useState(false)
  const act = useAction()
  const draftRef = useRef<HTMLDivElement>(null)

  const n = d ? (d.stages ? d.split.length : 1) : 1
  useEffect(() => { setupFee(n).then(setFee).catch(() => {}); platformBps().then(setBps).catch(() => {}); chainTime().then((t) => setNow(Number(t))).catch(() => {}) }, [n])

  const v = useMemo(() => (d ? validateDraft(d) : undefined), [d])
  const sch = useMemo(() => (d ? schedule(d, now) : undefined), [d, now])
  const set = (p: Partial<Draft>) => setD((x) => {
    const y = { ...(x as Draft), ...p }
    y.total = Math.round(y.perSlot * y.slots * 1e6) / 1e6
    return y
  })

  async function send(t = text) {
    const s = t.trim()
    if (!s) return
    await act.run('Reading', async () => {
      const p = await parse(s)
      setParsed(p); setSentence(s); setD(p.draft); setText(''); setTouched(false)
      setName(p.draft.about || '')
      setTimeout(() => draftRef.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 50)
    })
  }

  async function confirm() {
    setTouched(true)
    if (!d || !v?.ok || !sch || fee1 == null) return
    if (!w.wallet) { await w.connect(); return }
    if (isDemo() && w.role === 'creator') { act.setError('Switch to Project in the demo bar to fund a campaign.'); return }
    const token = tokenAddr(d.token)
    const per = parseUnits(String(d.perSlot), 6)
    const total = per * BigInt(d.slots)
    const steps = Array.from({ length: d.slots }, (_, i) => ({ label: `Slot ${i + 1}${d.handles[i] && d.wallets[i] ? ` for @${d.handles[i]}` : ' (open)'}`, state: 'waiting' }))
    setProgress(steps)
    await act.run('Funding', async () => {
      try {
        if (!isDemo()) {
          const allowance = await tokenAllowance(token, w.wallet!.address, cfg.escrow)
          if (allowance < total) await approveToken(w.wallet!, token, total)
        }
        let campaignId = 0
        for (let i = 0; i < d.slots; i++) {
          setProgress((p) => p.map((x, j) => (j === i ? { ...x, state: 'funding…' } : x)))
          const pre = d.handles[i] && d.wallets[i]
          const t: Terms = {
            kol: pre ? d.wallets[i] : ZERO, token, amount: per, notBefore: BigInt(sch.notBefore), postBy: BigInt(sch.postBy),
            handle: pre ? d.handles[i] : '', link: d.link, tag: d.tag, text: d.text, at: sch.at.map(BigInt), bps: sch.bps,
          }
          const r = await createDealTx(w.wallet!, t, campaignId, fee1, { name: name.trim() || undefined })
          campaignId = r.campaignId
          setProgress((p) => p.map((x, j) => (j === i ? { ...x, state: `deal ${r.dealId} funded` } : x)))
        }
        location.hash = `#/campaign/${campaignId}`
      } catch (e) { throw new Error(revertReason(e)) }
    })
  }

  const err = (k: keyof Draft | 'rules') => (touched || d ? v?.errors[k] : undefined)
  const tokenSym = d?.token ?? 'USDC'
  const setupTotal = fee1 != null && d ? fee1 * BigInt(Math.max(d.slots || 0, 0)) : undefined

  return (
    <>
      <section className="page-top">
        <div className="wrap">
          <h1>Describe the campaign.</h1>
          <p>One sentence is enough. You get an editable draft. Nothing is funded until you confirm.</p>
        </div>
      </section>
      <div className="wrap main-pad">
        <div className="chat">
          <div className="msg-a"><span className="av" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="#FFC61A" /></svg></span>
            <div className="bub">How many creators, how much in total, how long the posts must stay up, and what must each post contain?</div></div>

          {sentence && (
            <div className="msg-u" aria-label="Your campaign sentence">
              <Sentence text={sentence} spans={parsed?.spans ?? []} />
              <span className="meta">Colours show what was read from your sentence. Each maps to a field in the draft.</span>
            </div>
          )}
          {parsed && d && (
            <div className="msg-a"><span className="av" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="#FFC61A" /></svg></span>
              <div className="bub" aria-live="polite">
                Draft ready: {d.slots || '?'} slots at {shown(d.perSlot) || '?'} {d.token}, posts up for {d.durationDays} days{d.stages ? `, paid in ${d.split.length} stages` : ', paid once at the end'}.
                {' '}{v?.ok ? 'Nothing is funded until you confirm.' : 'A few fields need a look before you can confirm.'}
                {' '}<span className="src">{parsed.source === 'gemini' ? 'Read by Gemini, checked here' : 'Read by the built-in parser'}</span>
              </div></div>
          )}

          {d && (
            <div className="draft-grid" ref={draftRef} style={{ scrollMarginTop: 24 }}>
              <form className="card" onSubmit={(e) => { e.preventDefault(); void confirm() }} noValidate>
                <h2>Campaign draft</h2>
                <p className="sub">Editable. Not funded.</p>
                <div className="fields">
                  <div className="fld"><span className="sw dur" aria-hidden="true" />
                    <Field label="Campaign name (shown on the claim page)" id="name"><input id="name" name="name" className="inp" autoComplete="off" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="X Layer TapeOut launch…" /></Field>
                  </div>
                  <div className="fld"><span className="sw amt" aria-hidden="true" />
                    <div className="stack" style={{ gap: 12 }}>
                      <div className="two">
                        <Field label="Per creator" id="per" error={err('perSlot')}><input id="per" name="per" className="inp mono" inputMode="decimal" autoComplete="off" aria-invalid={!!err('perSlot')} value={shown(d.perSlot)} onChange={(e) => set({ perSlot: num(e.target.value) })} /></Field>
                        <Field label="Creators" id="slots" error={err('slots')}><input id="slots" name="slots" className="inp mono" inputMode="numeric" autoComplete="off" aria-invalid={!!err('slots')} value={shown(d.slots)} onChange={(e) => set({ slots: Math.round(num(e.target.value)) })} /></Field>
                      </div>
                      <div className="choices" role="group" aria-label="Token">
                        {(['USDC', 'USDT', 'USDT0'] as const).map((t) => <button type="button" key={t} className="ch" aria-pressed={d.token === t} onClick={() => set({ token: t })}><Check />{t}</button>)}
                      </div>
                      {err('total') && <p className="err">{err('total')}</p>}
                    </div>
                  </div>
                  <div className="fld"><span className="sw cnt" aria-hidden="true" />
                    <div className="two">
                      <Field label="Days to post" id="win" error={err('postWindowDays')}><input id="win" name="win" className="inp mono" inputMode="numeric" autoComplete="off" value={shown(d.postWindowDays)} onChange={(e) => set({ postWindowDays: Math.round(num(e.target.value)) })} /></Field>
                      <Field label="Keep the post up for (days)" id="dur" error={err('durationDays')}><input id="dur" name="dur" className="inp mono" inputMode="numeric" autoComplete="off" value={shown(d.durationDays)} onChange={(e) => set({ durationDays: Math.round(num(e.target.value)) })} /></Field>
                    </div>
                  </div>
                  <div className="fld"><span className="sw dur" aria-hidden="true" />
                    <div className="stack" style={{ gap: 10 }}>
                      <button type="button" className="toggle" aria-pressed={d.stages} onClick={() => set({ stages: !d.stages, split: !d.stages ? (d.split.length > 1 ? d.split : SPLITS[0].bps) : d.split })}>
                        <span>Pay in stages<small>Optional. Up to 3 dated payments, each after a fresh check.</small></span>
                        <span className="box"><Check /></span>
                      </button>
                      {d.stages && (
                        <div className="choices" role="group" aria-label="Split">
                          {SPLITS.map((s) => <button type="button" key={s.label} className="ch mono" aria-pressed={s.bps.join() === d.split.join()} onClick={() => set({ split: s.bps })}><Check />{s.label}</button>)}
                        </div>
                      )}
                      {err('split') && <p className="err">{err('split')}</p>}
                    </div>
                  </div>
                  <div className="fld"><span className="sw rule" aria-hidden="true" />
                    <div className="stack" style={{ gap: 12 }}>
                      <Field label="Link the post must include" id="link" error={err('link')}><input id="link" name="link" className="inp mono" autoComplete="off" spellCheck={false} value={d.link} onChange={(e) => set({ link: e.target.value.trim() })} placeholder="example.com/page…" /></Field>
                      <div className="two">
                        <Field label="#tag or @mention" id="tag" error={err('tag')}><input id="tag" name="tag" className="inp mono" autoComplete="off" spellCheck={false} value={d.tag} onChange={(e) => set({ tag: e.target.value.trim() })} placeholder="#TapeOut…" /></Field>
                        <Field label="Exact text (optional)" id="text" error={err('text')}><input id="text" name="text" className="inp" autoComplete="off" value={d.text} onChange={(e) => set({ text: e.target.value })} placeholder="Built on X Layer…" /></Field>
                      </div>
                      {err('rules') && <p className="err">{err('rules')}</p>}
                    </div>
                  </div>
                  {(d.handles.length > 0 || err('handles') || err('wallets')) && (
                    <div className="fld"><span className="sw cnt" aria-hidden="true" />
                      <div>
                        <p className="lab">Named creators</p>
                        <p className="hint">{d.handles.map((h) => '@' + h).join(', ')}. {d.wallets.length ? 'Pre-assigned to their wallets.' : 'They claim through the link like anyone else; add wallets in the sentence to pre-assign.'}</p>
                        {(err('handles') || err('wallets')) && <p className="err">{err('handles') || err('wallets')}</p>}
                      </div>
                    </div>
                  )}
                </div>
              </form>

              <div className="side">
                <div className="prev">
                  <h2>Each creator is paid like this</h2>
                  {sch && v?.ok ? (
                    <ul className="progress">
                      <li><span>Post by</span><span className="st">{fmtDate(sch.postBy)}</span></li>
                      {sch.at.map((t, i) => {
                        const g = parseUnits(String(d.perSlot), 6) * BigInt(sch.bps[i]) / 10000n
                        return <li key={i}><span>{sch.at.length > 1 ? `Payout ${i + 1} after a check on` : 'Paid after a check on'} {fmtDate(t)}</span><span className="st">{fmtAmount(tokenAddr(tokenSym), g - (g * bps) / 10000n)}</span></li>
                      })}
                    </ul>
                  ) : <p className="hint" style={{ color: '#B4B7C8' }}>Fix the highlighted fields to see the dates.</p>}
                </div>
                <div className="card">
                  <h2>Cost</h2>
                  <dl className="cost" style={{ marginTop: 16 }}>
                    <div><dt>Locked for creators</dt><dd>{Number.isFinite(d.total) ? d.total.toLocaleString('en-US', { minimumFractionDigits: 2 }) : '?'} {tokenSym}</dd></div>
                    <div><dt>Setup, paid now ({d.slots || 0} × {fee1 != null ? formatEther(fee1) : '…'})</dt><dd>{setupTotal != null ? formatEther(setupTotal) : '…'} OKB</dd></div>
                    <div><dt>Platform fee, on each payout only</dt><dd>{Number(bps) / 100}%</dd></div>
                    <div className="tot"><dt>Funds locked today</dt><dd>{Number.isFinite(d.total) ? d.total.toLocaleString('en-US', { minimumFractionDigits: 2 }) : '?'} {tokenSym}</dd></div>
                  </dl>
                  <button type="button" className="btn k lg full" style={{ marginTop: 20 }} disabled={!!act.busy || !v?.ok} onClick={() => void confirm()}>
                    {act.busy === 'Funding' ? 'Funding…' : !w.wallet ? 'Connect wallet to confirm' : `Confirm and lock ${d.slots || 0} slots`}
                  </button>
                  <p className="hint">Opens {d.slots || 0} deals, one container each. You can share the claim link right after.</p>
                  {progress.length > 0 && <ul className="progress" style={{ color: 'var(--ink)' }} aria-live="polite">{progress.map((p) => <li key={p.label} style={{ borderColor: 'var(--line)' }}><span>{p.label}</span><span className="st">{p.state}</span></li>)}</ul>}
                  {act.error && <p className="alert" role="alert" style={{ marginTop: 16 }}>{act.error}</p>}
                </div>
              </div>
            </div>
          )}

          <form className="composer" onSubmit={(e) => { e.preventDefault(); void send() }}>
            <label htmlFor="say" className="sr">Describe your campaign</label>
            <textarea id="say" name="say" className="inp" rows={2} autoComplete="off" maxLength={500} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }}
              placeholder={d ? 'Describe it again to start over…' : '$500 for 10 creators over a month, must contain #TapeOut…'} />
            <button type="submit" className="btn k" disabled={!!act.busy || !text.trim()}>{act.busy === 'Reading' ? 'Reading…' : 'Send'}</button>
          </form>
          {!d && (
            <div>
              <p className="hint">Try one:</p>
              <div className="examples">{EXAMPLES.map((x) => <button type="button" key={x} className="ex" onClick={() => void send(x)}>{x}</button>)}</div>
            </div>
          )}
          {!d && act.error && <p className="alert" role="alert">{act.error}</p>}
        </div>
      </div>
    </>
  )
}
