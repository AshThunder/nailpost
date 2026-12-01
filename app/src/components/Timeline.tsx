import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import type { Deal } from '@/lib/chain'
import { fmtDate } from '@/lib/time'
import { Nail } from './bits'

type Step = { label: string; when?: string; state: 'done' | 'now' | 'next' | 'skip' }

export function Timeline({ deal, refundedAt, paidAt, now }: { deal: Deal; refundedAt?: number; paidAt?: number; now: bigint }) {
  const s = deal.status
  const live = s === 'Live' || s === 'Paid' || (s === 'Refunded' && deal.holdEnds > 0n)
  const steps: Step[] = [
    { label: 'Funded', when: fmtDate(deal.createdAt), state: 'done' },
    { label: 'Post accepted', when: live ? fmtDate(deal.holdEnds - deal.terms.holdSecs) : `by ${fmtDate(deal.terms.postBy)}`, state: live ? 'done' : s === 'Funded' ? 'now' : 'skip' },
    { label: 'Hold ends', when: live ? fmtDate(deal.holdEnds) : `${Number(deal.terms.holdSecs) / 3600} h after acceptance`, state: s === 'Paid' || (live && now >= deal.holdEnds) ? 'done' : s === 'Live' ? 'now' : s === 'Refunded' ? 'skip' : 'next' },
    s === 'Refunded'
      ? { label: 'Refunded', when: refundedAt ? fmtDate(refundedAt) : undefined, state: 'done' }
      : { label: 'Paid', when: paidAt ? fmtDate(paidAt) : undefined, state: s === 'Paid' ? 'done' : 'next' },
  ]
  return (
    <ol className="grid grid-cols-4">
      {steps.map((st, i) => (
        <li key={st.label} className="relative pr-3">
          {i < steps.length - 1 && <span aria-hidden className={cn('absolute top-[4px] left-3 right-0 h-px', st.state === 'done' ? 'bg-foreground' : 'bg-input')} />}
          <motion.div layout className="relative flex">
            <Nail status={st.state === 'done' ? (st.label === 'Refunded' ? 'Refunded' : st.label === 'Paid' ? 'Paid' : 'Live') : st.state === 'now' ? 'Funded' : 'Pending'}
              className={cn(st.state === 'now' && 'ring-4 ring-brass-wash')} />
          </motion.div>
          <p className={cn('mt-2.5 text-sm font-medium', (st.state === 'next' || st.state === 'skip') && 'text-muted-foreground', st.state === 'skip' && 'line-through')}>{st.label}</p>
          <p className="num mt-0.5 text-xs text-muted-foreground">{st.when ?? ''}</p>
        </li>
      ))}
    </ol>
  )
}
