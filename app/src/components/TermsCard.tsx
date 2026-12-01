import type { Terms } from '@/lib/chain'
import { fmtAmount } from '@/lib/chain'
import { fmtDate, fmtSpan, short } from '@/lib/time'

/** The pinned notice: what the creator must post, and what they get for it. */
export function TermsCard({ t, dealId }: { t: Terms; dealId?: number }) {
  const needs = [t.link && ['Link', t.link], t.tag && ['Mention', t.tag], t.text && ['Text', `"${t.text}"`]].filter(Boolean) as string[][]
  return (
    <article className="relative rounded-lg border border-input bg-card px-6 pt-7 pb-5">
      <span aria-hidden className="absolute top-3 left-1/2 size-3 -translate-x-1/2 rounded-full border-2 border-brass-ink bg-brass" />
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-sm text-muted-foreground">{dealId ? `Deal ${dealId}` : 'Draft deal'}</p>
        <p className="num text-sm text-muted-foreground">{t.kol ? short(t.kol) : 'creator wallet'}</p>
      </div>
      <p className="mt-3 text-[1.35rem] leading-snug font-semibold tracking-[-0.01em]">
        {fmtAmount(t.token, t.amount)} to <span className="text-brass-ink">@{t.handle || 'handle'}</span>
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        for one post, kept up for {fmtSpan(Number(t.holdSecs))} after it is accepted.
      </p>
      <dl className="mt-4 space-y-1.5 border-t border-dashed border-input pt-4 text-sm">
        {needs.length === 0 && <p className="text-muted-foreground">Any post from this account counts.</p>}
        {needs.map(([k, v]) => (
          <div key={k} className="flex gap-3"><dt className="w-16 shrink-0 text-muted-foreground">{k}</dt><dd className="num min-w-0 break-all text-[0.85rem]">{v}</dd></div>
        ))}
        <div className="flex gap-3"><dt className="w-16 shrink-0 text-muted-foreground">Window</dt><dd className="num text-[0.85rem]">{fmtDate(t.notBefore)} to {fmtDate(t.postBy)}</dd></div>
      </dl>
    </article>
  )
}
