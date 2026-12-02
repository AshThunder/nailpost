import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Choice } from '@/components/ui/choice'
import { Notice, Section } from '@/components/bits'
import { TermsCard } from '@/components/TermsCard'
import { approveToken, cfg, createDealTx, createdDealId, DEMO_PROJECT, demoWallet, formatEther, isDemo, parseUnits, platformBps, revertReason, SAMPLE, setupFee, tokenAllowance, type Terms } from '@/lib/chain'
import { useWallet } from '@/lib/wallet'

const HOLDS = [['86400', '24 hours'], ['259200', '3 days'], ['604800', '7 days']] as const
const toLocal = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const toUnix = (s: string) => BigInt(Math.floor(new Date(s).getTime() / 1000))

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="field grid gap-1.5">
      <Label htmlFor={id} className="text-sm font-medium">{label}</Label>
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
      {children}
      {error && <p id={`${id}-err`} className="err text-xs text-destructive">Error: {error}</p>}
    </div>
  )
}

type Step = { label: string; state: 'wait' | 'run' | 'done' | 'fail' }

export default function NewDeal() {
  const w = useWallet()
  const [f, setF] = useState({ handle: '', kol: '', token: 'USDC', amount: '', notBefore: toLocal(new Date()), postBy: toLocal(new Date(Date.now() + 3 * 864e5)), hold: '259200', link: '', tag: '', text: '' })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const [fees, setFees] = useState<{ setup: bigint; bps: bigint }>()
  const [steps, setSteps] = useState<Step[]>([])
  const [err, setErr] = useState<string>()

  useEffect(() => { Promise.all([setupFee(), platformBps()]).then(([setup, bps]) => setFees({ setup, bps })).catch(() => {}) }, [])

  const tokenAddr = (cfg.tokens as Record<string, string>)[f.token]
  const terms: Terms = useMemo(() => ({
    kol: f.kol, token: tokenAddr, amount: (() => { try { return parseUnits(f.amount || '0', 6) } catch { return 0n } })(),
    notBefore: f.notBefore ? toUnix(f.notBefore) : 0n, postBy: f.postBy ? toUnix(f.postBy) : 0n, holdSecs: BigInt(f.hold),
    handle: f.handle.replace(/^@/, '').toLowerCase(), link: f.link.trim(), tag: f.tag.trim(), text: f.text.trim(),
  }), [f, tokenAddr])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setErr(undefined)
    const signer = w.wallet ?? (isDemo() ? demoWallet(w.address || DEMO_PROJECT) : undefined)
    if (!signer) { await w.connect(); return }
    if (terms.postBy <= terms.notBefore) { setErr('The post deadline must be after the earliest post time.'); return }
    const s: Step[] = [{ label: `Allow escrow to take ${f.amount} ${f.token}`, state: 'run' }, { label: 'Create deal, tape out its circuit and open its container', state: 'wait' }]
    setSteps([...s])
    try {
      if ((await tokenAllowance(tokenAddr, signer.address, cfg.escrow)) < terms.amount) await approveToken(signer, tokenAddr, terms.amount)
      s[0].state = 'done'; s[1].state = 'run'; setSteps([...s])
      const fee = await setupFee()
      const rc = await createDealTx(signer, terms, fee)
      s[1].state = 'done'; setSteps([...s])
      location.hash = `#/d/${createdDealId(rc)}`
    } catch (x) {
      const i = s.findIndex((st) => st.state === 'run'); if (i >= 0) s[i].state = 'fail'
      setSteps([...s]); setErr(revertReason(x))
    }
  }

  const busy = steps.some((s) => s.state === 'run')
  return (
    <div className="grid gap-8">
      <div>
        <h1 className="text-[2rem] leading-tight font-semibold tracking-[-0.02em]">New deal</h1>
        <p className="mt-2 max-w-[62ch] text-muted-foreground">Set what the post must contain and how long it must stay up. The fee is locked in a container made for this deal alone.</p>
        {isDemo() && (
          <p className="mt-3">
            <button type="button" className="text-sm text-brass-ink underline underline-offset-2 hover:text-foreground"
              onClick={() => setF({ ...f, handle: SAMPLE.handle, kol: SAMPLE.kol, amount: SAMPLE.amount, hold: '86400', link: SAMPLE.link, tag: SAMPLE.tag, text: SAMPLE.text })}>
              Fill a sample deal
            </button>
            <span className="text-sm text-muted-foreground"> — then lock funds. No wallet and no real USDC are used.</span>
          </p>
        )}
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <form onSubmit={submit} className="grid gap-6" noValidate={false}>
          <Section title="Creator">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="handle" label="X handle" hint="The account that must post." error="Use letters, numbers or _ (up to 15).">
                <Input id="handle" required pattern="@?[A-Za-z0-9_]{1,15}" placeholder="@handle" value={f.handle} onChange={set('handle')} aria-describedby="handle-hint" autoComplete="off" />
              </Field>
              <Field id="kol" label="Creator wallet" hint="Gets paid on X Layer." error="Enter a 0x address with 40 hex characters.">
                <Input id="kol" required pattern="0x[a-fA-F0-9]{40}" placeholder="0x…" className="num" value={f.kol} onChange={set('kol')} aria-describedby="kol-hint" autoComplete="off" spellCheck={false} />
              </Field>
            </div>
          </Section>

          <Section title="Payment">
            <div className="grid gap-5 sm:grid-cols-[auto_1fr]">
              <div className="grid gap-1.5">
                <span id="token-label" className="text-sm font-medium">Token</span>
                <Choice label="Token" value={f.token} onChange={(v) => setF({ ...f, token: v })}
                  options={Object.keys(cfg.tokens).map((t) => ({ value: t, label: t }))} />
              </div>
              <Field id="amount" label="Amount" error="Enter at least 1.">
                <Input id="amount" required type="number" inputMode="decimal" min="1" step="0.01" placeholder="500" className="num" value={f.amount} onChange={set('amount')} />
              </Field>
            </div>
          </Section>

          <Section title="Post rules">
            <div className="grid gap-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <Field id="notBefore" label="Earliest post time"><Input id="notBefore" required type="datetime-local" className="num" value={f.notBefore} onChange={set('notBefore')} /></Field>
                <Field id="postBy" label="Post accepted by" error="Pick a time after the earliest post time."><Input id="postBy" required type="datetime-local" min={f.notBefore} className="num" value={f.postBy} onChange={set('postBy')} /></Field>
              </div>
              <div className="grid gap-1.5">
                <span id="hold-label" className="text-sm font-medium">Must stay up for</span>
                <Choice label="Must stay up for" value={f.hold} onChange={(v) => setF({ ...f, hold: v })}
                  options={HOLDS.map(([v, l]) => ({ value: v, label: l }))} />
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field id="link" label="Link it must include" hint="Optional. Part of the URL is enough."><Input id="link" placeholder="web3.okx.com/xlayer" className="num" value={f.link} onChange={set('link')} aria-describedby="link-hint" /></Field>
                <Field id="tag" label="Mention or hashtag" hint="Optional, with @ or #." error="Start with @ or #.">
                  <Input id="tag" pattern="[@#][A-Za-z0-9_]+" placeholder="@XLayerOfficial" value={f.tag} onChange={set('tag')} aria-describedby="tag-hint" />
                </Field>
              </div>
              <Field id="text" label="Text it must contain" hint="Optional. Matched without case."><Input id="text" placeholder="TapeOut" value={f.text} onChange={set('text')} aria-describedby="text-hint" /></Field>
            </div>
          </Section>

          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" size="lg" disabled={busy}>{busy ? 'Working…' : isDemo() ? 'Lock funds (demo)' : !w.address ? 'Connect wallet to fund' : 'Lock funds and create deal'}</Button>
            <p className="text-sm text-muted-foreground">{isDemo() ? 'Simulated: the fee is recorded in this browser only.' : 'Two wallet prompts: token approval, then the deal.'}</p>
          </div>
          {steps.length > 0 && (
            <ol className="page-enter grid gap-2 text-sm">
              {steps.map((s) => (
                <li key={s.label} className="flex items-center gap-3">
                  <span className={`num w-12 text-xs ${s.state === 'done' ? 'text-ok' : s.state === 'fail' ? 'text-destructive' : s.state === 'run' ? 'text-brass-ink' : 'text-muted-foreground'}`}>
                    {{ wait: 'next', run: 'now', done: 'done', fail: 'failed' }[s.state]}
                  </span>{s.label}
                </li>
              ))}
            </ol>
          )}
          {err && <Notice tone="bad">{err}</Notice>}
        </form>

        <aside className="grid gap-4 lg:sticky lg:top-6">
          <TermsCard t={terms} />
          <dl className="rounded-lg border border-border bg-card px-5 py-3 text-sm">
            <div className="flex justify-between py-1.5"><dt className="text-muted-foreground">Locked for the creator</dt><dd className="num">{f.amount || '0'} {f.token}</dd></div>
            <div className="flex justify-between py-1.5"><dt className="text-muted-foreground">Deal setup, paid now</dt><dd className="num">{fees ? `${Number(formatEther(fees.setup)).toFixed(4)} OKB` : '…'}</dd></div>
            <div className="flex justify-between border-t border-border py-1.5 pt-2.5"><dt className="text-muted-foreground">Platform fee, only on payout</dt><dd className="num">{fees ? `${Number(fees.bps) / 100}%` : '…'}</dd></div>
            <p className="pt-1.5 text-xs text-muted-foreground">Setup covers the deal's TapeOut circuit, its container and the release call. Refunds carry no platform fee.</p>
          </dl>
        </aside>
      </div>
    </div>
  )
}
