import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { onDemoChange, isDemo, fmtAmount, trancheAmount, type Deal, type Status } from '@/lib/chain'
import { fmtDate } from '@/lib/time'

export const Check = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5 6.5 12 13 4.5" /></svg>
)
export const Logo = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#FFC61A" stroke="#0A0B12" strokeWidth="3.5" /></svg>
)

/** Re-runs `fn` on mount, on demand, and whenever the demo state changes. */
export function useData<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string>()
  const load = useCallback(() => { fn().then((d) => { setData(d); setError(undefined) }).catch((e) => setError(String(e?.message || e))) }, deps) // eslint-disable-line
  useEffect(() => { load(); return isDemo() ? onDemoChange(load) : undefined }, [load])
  return { data, error, reload: load }
}

/** Runs an async action with busy and error state. */
export function useAction() {
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const run = useCallback(async (label: string, f: () => Promise<unknown>) => {
    setBusy(label); setError(undefined)
    try { return await f() } catch (e: any) { setError(String(e?.message || e)) } finally { setBusy(undefined) }
  }, [])
  return { busy, error, setError, run }
}

export type SlotState = 'open' | 'claimed' | 'live' | 'paid' | 'refunded'
export function slotState(d: Deal): SlotState {
  if (d.status === 'Paid') return 'paid'
  if (d.status === 'Refunded') return 'refunded'
  if (d.status === 'Live') return 'live'
  return /^0x0{40}$/i.test(d.terms.kol) ? 'open' : 'claimed'
}
const LABEL: Record<SlotState, string> = { open: 'Open', claimed: 'Claimed', live: 'Post live', paid: 'Paid', refunded: 'Refunded' }
export function StatusChip({ d, status }: { d?: Deal; status?: Status }) {
  const s = d ? slotState(d) : (status === 'Paid' ? 'paid' : status === 'Refunded' ? 'refunded' : status === 'Live' ? 'live' : 'claimed')
  const partial = d && d.status === 'Live' && d.released > 0n
  return <span className={`chipx ${s}`}>{s === 'paid' && <Check />}{partial ? `Paid ${d!.nextTranche} of ${d!.terms.at.length}` : LABEL[s]}</span>
}

export function Field({ label, id, error, hint, children }: { label: string; id: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? <p className="err" id={`${id}-err`}>{error}</p> : hint ? <p className="hint">{hint}</p> : null}
    </div>
  )
}

/** Compact payout schedule. Single payouts read as one line; stages list each date. */
export function Schedule({ d, bps }: { d: Deal; bps: bigint }) {
  const t = d.terms
  return (
    <div className="sched" role="list">
      {t.at.map((at, i) => {
        const g = trancheAmount(t, i)
        const paid = i < d.nextTranche
        const cls = paid ? 'paid' : i === d.nextTranche && d.status === 'Live' ? 'next' : ''
        return (
          <div role="listitem" key={i} className={`row ${cls}`}>
            <span className="dot">{paid && <Check />}</span>
            <span>{t.at.length > 1 ? `Payout ${i + 1} · ${t.bps[i] / 100}%` : 'Payout'}<span className="when"> · {paid ? 'paid' : d.status === 'Refunded' ? 'refunded to the project' : `after a check on ${fmtDate(at)}`}</span></span>
            <span className="amt">{fmtAmount(t.token, g - (g * bps) / 10000n)}</span>
          </div>
        )
      })}
    </div>
  )
}

export function Loading({ what = 'Loading…' }: { what?: string }) {
  return <p className="loading wrap" role="status">{what}</p>
}
